// Highlights Collector Workflow — bulk-fetches highlights from all sources
// Runs at :15 and :45 past each hour (15,45 * * * *)

import { WorkflowEntrypoint, WorkflowStep, WorkflowEvent } from 'cloudflare:workers';
import { D1Storage } from '../storage/d1';
import {
  RedditExtractor,
  ScorebatExtractor,
  TwitterExtractor,
  dedupInsertHighlights,
  populateHighlightLeagues,
} from '@topbin/highlight-collector';
import { extractEmbedId } from '@topbin/scorebat';
import type { Match, Highlight } from '@topbin/highlight-collector';
import { findEspnEvent, fetchMatchHighlights, LEAGUE_SLUGS } from '@topbin/espn';
import type { MatchReference } from '@topbin/espn';
import { isSinglePlay } from '../../packages/highlight-collector/src/plays';
import { logger } from '@topbin/observability';
import { HIGHLIGHT_SOURCES } from '../../config/highlights';

interface Env {
  DB: D1Database;
  CACHE: KVNamespace;
  ETL_RAW_DATA: R2Bucket;
  HIGHLIGHT_CLEANER?: Fetcher;
  ANTHROPIC_API_KEY?: string;
  TWITTER_PUBLIC_BEARER_TOKEN?: string;
  AXIOM_API_TOKEN?: string;
  ENVIRONMENT?: string;
}

interface CollectorParams {
  daysBack?: number;
}

export class HighlightsCollectorWorkflow extends WorkflowEntrypoint<Env, CollectorParams> {
  async run(event: WorkflowEvent<CollectorParams>, step: WorkflowStep) {
    const daysBack = event.payload?.daysBack ?? 3;

    logger.configure(this.env);
    logger.resetTags();
    logger.setTags({ worker: 'etl', workflow: 'highlights-collector' });

    const d1 = new D1Storage(this.env.DB);

    const importId = await step.do('create-import', () => d1.createImport('highlights-collector'));

    // Fetch recent matches to pass to extractors for matching
    const matches = await step.do('fetch-matches', async () => {
      const { results } = await this.env.DB.prepare(`
        SELECT match_key, home_team, away_team, home_score, away_score,
               competition, competition_code, status, utc_date,
               CASE WHEN competition_code = 'ELC' THEN events END AS events
        FROM matches
        WHERE utc_date >= datetime('now', '-' || ? || ' days')
          AND status IN ('LIVE', 'FINISHED') AND utc_date <= datetime('now', '+1 day')
        ORDER BY utc_date DESC
      `).bind(Math.max(daysBack, 6)).all();
      return results as unknown as Match[];
    });

    // Run each extractor as a separate step so failures are isolated
    const redditHighlights = HIGHLIGHT_SOURCES.reddit.enabled ? await step.do('extract-reddit', {
      retries: { limit: 1, delay: '5 seconds' },
    }, async () => {
      const result = await new RedditExtractor().extract(matches);
      return result.data;
    }).catch(() => [] as Highlight[]) : [];

    const scorebatHighlights = HIGHLIGHT_SOURCES.scorebat.enabled
      ? await step.do('extract-scorebat', {
          retries: { limit: 1, delay: '5 seconds' },
        }, async () => {
          const result = await new ScorebatExtractor().extract(matches);
          return result.data;
        }).catch(() => [] as Highlight[])
      : [];

    // Pre-warm KV cache with resolved ScoreBat embed URLs so the first user gets a cache hit
    if (scorebatHighlights.length > 0 && this.env.CACHE) {
      await step.do('warm-scorebat-cache', async () => {
        const SCOREBAT_CACHE_TTL = 24 * 60 * 60; // 24 hours
        await Promise.all(scorebatHighlights.map(async (h) => {
          // Resolved highlights: fallback holds original ScoreBat embed; video_embed is the resolved embed
          // Non-YouTube resolved: video_embed is original, video_url is resolved
          const embedHtml = h.video_embed_fallback || h.video_embed;
          const embedId = embedHtml ? extractEmbedId(embedHtml) : null;
          if (!embedId || !h.video_url) return;
          const cacheKey = `scorebat:${embedId}`;
          const existing = await this.env.CACHE.get(cacheKey);
          if (existing) return; // already cached
          const result = { embedUrl: h.video_embed || h.video_url, watchUrl: h.video_url, service: 'scorebat' };
          await this.env.CACHE.put(cacheKey, JSON.stringify(result), { expirationTtl: SCOREBAT_CACHE_TTL });
        }));
      }).catch(() => {}); // non-fatal
    }

    const twitterResult = await step.do('extract-twitter', {
      retries: { limit: 1, delay: '10 seconds' },
    }, async () => {
      const result = await new TwitterExtractor(undefined, undefined, this.env.TWITTER_PUBLIC_BEARER_TOKEN).extract(matches);
      // Twitter offers several MP4 renditions of the same post.
      const { results } = await this.env.DB.prepare(
        `SELECT video_embed FROM highlights WHERE source = 'twitter'
         AND content_type = 'play' AND published_at >= date('now', '-6 days')`
      ).all<{ video_embed: string }>();
      const seen = new Set(results.map(row => row.video_embed));
      return result.data.filter(h => {
        if (!h.video_embed) return true;
        if (seen.has(h.video_embed)) return false;
        seen.add(h.video_embed);
        return true;
      });
    }).catch(async err => {
      await logger.error('plays:twitter-failed', err);
      return null;
    });
    const twitterHighlights = twitterResult ?? [];

    // ESPN: call public API for each finished match to find highlight videos
    // Fetch match keys that already have ESPN highlights so we can prioritize matches without
    const existingEspnKeys = new Set(await step.do('fetch-espn-keys', async () => {
      const { results } = await this.env.DB.prepare(
        `SELECT DISTINCT match_key FROM highlights WHERE source = 'espn' AND content_type = 'play' AND published_at >= date('now', '-7 days')`
      ).all();
      return (results || []).map((r: any) => r.match_key as string);
    }));

    const espnHighlights = await step.do('extract-espn', {
      retries: { limit: 1, delay: '5 seconds' },
    }, async () => {
      // Leagues where ESPN typically has video content
      const ESPN_VIDEO_LEAGUES = new Set(['PL', 'PD', 'BL1', 'SA', 'FL1', 'CL', 'EL', 'MLS', 'UECL', 'ELC']);
      const finishedMatches = matches.filter(m => m.status === 'FINISHED');
      // Prioritize: matches without highlights in video-capable leagues first,
      // then other matches without highlights, then matches that already have highlights
      finishedMatches.sort((a, b) => {
        const aHas = existingEspnKeys.has(a.match_key) ? 2 : 0;
        const bHas = existingEspnKeys.has(b.match_key) ? 2 : 0;
        const aVideo = ESPN_VIDEO_LEAGUES.has(a.competition_code) ? 0 : 1;
        const bVideo = ESPN_VIDEO_LEAGUES.has(b.competition_code) ? 0 : 1;
        return (aHas + aVideo) - (bHas + bVideo);
      });
      const highlights: Highlight[] = [];

      for (const m of finishedMatches.slice(0, 30)) {
        const ref: MatchReference = {
          id: m.match_key,
          homeTeam: m.home_team,
          awayTeam: m.away_team,
          homeScore: m.home_score ?? undefined,
          awayScore: m.away_score ?? undefined,
          competitionCode: m.competition_code,
          utcDate: m.utc_date,
        };
        const leagueSlug = LEAGUE_SLUGS[ref.competitionCode];
        if (!leagueSlug) continue;

        try {
          const eventId = await findEspnEvent(ref);
          if (!eventId) continue;

          const videos = await fetchMatchHighlights(eventId, leagueSlug, { highlightsOnly: false });
          const reels = videos.filter(v =>
            v.coverageType === 'Highlight' || v.coverageType === 'Highlights'
            || v.coverageType === 'OnePlay'
            || /game highlight/i.test(v.headline)
            || /goal/i.test(v.headline) || /scores/i.test(v.headline));
          const picks = reels.filter(v => !v.expirationDate || Date.parse(v.expirationDate) > Date.now());

          for (const v of picks) {
            const hasDirectMp4 = !!v.mp4Url;
            const hasHls = !!v.hlsUrl;
            // wsc MP4s (licensed clips) expire within days; HLS lasts much longer.
            // Named dm_... MP4s (ESPN-owned) are stable and served directly.
            const isWscMp4 = v.mp4Url?.includes('/motion/wsc/');
            const videoUrl = isWscMp4
              ? (v.hlsUrl || v.mp4Url)
              : hasDirectMp4 ? v.mp4Url : hasHls ? v.hlsUrl : undefined;
            const embedHtml = !videoUrl
              ? `<iframe src="https://www.espn.com/watch/syndicatedplayer/_/id/${v.id}" allow="autoplay; encrypted-media" style="width:100%;height:100%;border:none;"></iframe>`
              : undefined;
            const date = ref.utcDate.split('T')[0];

            const isHighlight = /highlight/i.test(v.headline)
              || /goal/i.test(v.headline)
              || /scores\s/i.test(v.headline)
              || (hasDirectMp4 && /highlight/i.test(v.mp4Url!));

            highlights.push({
              source: 'espn',
              title: v.headline,
              home_team: ref.homeTeam,
              away_team: ref.awayTeam,
              home_score: ref.homeScore,
              away_score: ref.awayScore,
              video_url: videoUrl,
              video_embed: embedHtml,
              thumbnail_url: v.thumbnail,
              match_key: m.match_key,
              match_date: date,
              published_at: ref.utcDate,
              league: m.competition_code,
              league_code: m.competition_code,
              duration_seconds: v.duration,
              content_type: isSinglePlay(v, videoUrl) ? 'play' : isHighlight ? 'highlight' : 'commentary',
            });
          }
        } catch {
          // Skip individual match failures
        }
      }
      return highlights;
    }).catch(() => [] as Highlight[]);

    const allHighlights = [...redditHighlights, ...scorebatHighlights, ...twitterHighlights, ...espnHighlights];
    const sources = {
      reddit: redditHighlights.length,
      scorebat: scorebatHighlights.length,
      twitter: twitterHighlights.length,
      espn: espnHighlights.length,
    };

    // Dedup-insert + backfill leagues
    const inserted = await step.do('load', async () => {
      const added = await dedupInsertHighlights(this.env.DB, allHighlights, importId);
      await populateHighlightLeagues(this.env.DB);
      return added;
    });

    const summary = `Highlights: ${inserted} inserted of ${allHighlights.length} (${Object.entries(sources).map(([k, v]) => `${k}:${v}`).join(', ')})`;

    await step.do('complete', () => d1.completeImport(importId, summary));

    const metrics = { ...sources, inserted, duplicates: allHighlights.length - inserted };
    const cleanup = this.env.HIGHLIGHT_CLEANER ? await step.do('trigger-cleaner', {
      retries: { limit: 1, delay: '10 seconds' },
    }, async () => {
      const response = await this.env.HIGHLIGHT_CLEANER!.fetch('https://highlight-cleaner/plays', { method: 'POST' });
      if (!response.ok) throw new Error('Cleanup HTTP ' + response.status);
      return response.json<{ checked: number; dead: number; repaired: number }>();
    }).catch(async error => {
      await logger.error('plays:cleanup-failed', error);
      return null;
    }) : null;

    const coverage = await step.do('play-coverage', async () => {
      const row = await this.env.DB.prepare(`
        SELECT COUNT(DISTINCT m.match_key) AS games, COUNT(DISTINCT h.match_key) AS covered,
               COUNT(h.id) AS plays, COUNT(DISTINCT h.source_account) AS accounts
        FROM matches m LEFT JOIN highlights h ON m.match_key=h.match_key
          AND h.content_type='play' AND h.video_dead=0
        WHERE m.status='FINISHED' AND julianday(m.utc_date) BETWEEN julianday('now','-7 days') AND julianday('now')
      `).first<{ games: number; covered: number; plays: number; accounts: number }>();
      const pct = row?.games ? Math.round(100 * row.covered / row.games) : null;
      return { ...row, coverage_pct: pct };
    });
    const failure = !cleanup ? 'Cleanup failed after load' : !twitterResult ? 'Club timelines failed' : undefined;
    await step.do('track', async () => {
      await d1.trackWorkflowRun(event.instanceId, 'highlights-collector', failure ? 'failed' : 'completed',
        failure, { ...metrics, cleanup, coverage });
      if (coverage.coverage_pct !== null && coverage.coverage_pct < 80) {
        await logger.warn('plays:coverage-low', coverage);
      }
      await logger.info('plays:load', { ...metrics, ...coverage, checked: cleanup?.checked, dead: cleanup?.dead, repaired: cleanup?.repaired });
      await logger.flush();
    });
    if (failure) throw new Error(failure);
  }
}
