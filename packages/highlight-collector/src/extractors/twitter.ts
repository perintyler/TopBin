// Twitter/X highlight extractor — uses GraphQL API via @topbin/twitter

import type { Match, Highlight, ExtractorResult, HighlightExtractor } from '../types';
import { fetchTwitterApiHighlights, setAnthropicApiKey, setTwitterBearerToken } from '@topbin/twitter';
import { logger } from '@topbin/observability';
import type { TwitterConfig } from '@topbin/twitter';
import { HANDLE_TO_TEAM } from '@topbin/twitter';
import { hasRecentFixture, fixtureForPost, playCandidate, pitchPreview } from '../plays';
import { TWITTER_CONFIG } from './twitter-accounts';

export class TwitterExtractor implements HighlightExtractor {
  private config: TwitterConfig;

  constructor(config?: TwitterConfig, anthropicApiKey?: string, twitterBearerToken?: string) {
    this.config = config ?? TWITTER_CONFIG;
    if (anthropicApiKey) setAnthropicApiKey(anthropicApiKey);
    if (twitterBearerToken) setTwitterBearerToken(twitterBearerToken);
  }

  async extract(matches: Match[]): Promise<ExtractorResult<Highlight>> {
    try {
      const now = Date.now();
      const accounts = this.config.accounts.filter(a =>
        a.enabled && hasRecentFixture(matches, now, HANDLE_TO_TEAM[a.handle.toLowerCase()])
      );
      const twitterHighlights = accounts.length === 0 ? [] : await Promise.race([
        fetchTwitterApiHighlights({ ...this.config, accounts }, {
          from: new Date(Date.now() - 96 * 60 * 60 * 1000),
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Twitter extraction timed out after 300s')), 300_000)
        ),
      ]);

      const highlights: Highlight[] = [];
      let candidates = 0, matched = 0, checked = 0, previewErrors = 0;
      for (const th of twitterHighlights) {
        if (!playCandidate(th.title, th.durationSeconds)) continue;
        candidates++;
        const account = th.sourceAccount.toLowerCase();
        const tags = [...th.title.matchAll(/@(\w+)/g)].map(m => HANDLE_TO_TEAM[m[1].toLowerCase()]).filter(Boolean);
        const club = account === 'skybetchamp' && tags.length === 1 ? tags[0] : HANDLE_TO_TEAM[account];
        const fixture = fixtureForPost(th, matches, club);
        if (!fixture) continue;
        matched++;
        if (!th.videoUrl.startsWith('https://video.twimg.com/')) continue;
        try {
          checked++;
          if (!await pitchPreview(th.thumbnailUrl)) continue;
        } catch (error) {
          if (previewErrors === 0) {
            await logger.warn('plays:preview-failed', {
              error_message: String(error).slice(0, 200),
            });
          }
          previewErrors++;
          continue;
        }
        highlights.push({
          source: 'twitter', source_account: th.sourceAccount, title: th.title,
          home_team: fixture.home_team, away_team: fixture.away_team,
          home_score: fixture.home_score ?? undefined, away_score: fixture.away_score ?? undefined,
          league: fixture.competition, league_code: fixture.competition_code,
          match_key: fixture.match_key, match_date: fixture.utc_date,
          published_at: th.publishedAt, duration_seconds: th.durationSeconds,
          video_url: th.videoUrl, video_embed: th.videoEmbed, thumbnail_url: th.thumbnailUrl,
          content_type: 'play', playback: th.playback,
        });
      }
      await logger.info('plays:club-filter', {
        eligibleAccounts: accounts.length, rejected: twitterHighlights.length - highlights.length, total: twitterHighlights.length, candidates, matched, checked, previewErrors, count: highlights.length,
      });

      if (checked > 0 && previewErrors === checked) {
        throw new Error('Every eligible preview failed');
      }
      return {
        data: highlights,
        raw: twitterHighlights,
        source: 'twitter',
        extractedAt: new Date().toISOString(),
      };
    } catch (error) {
      logger.error('[TwitterExtractor] Error:', error);
      throw error;
    }
  }
}
