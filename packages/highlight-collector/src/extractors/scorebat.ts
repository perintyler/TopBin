// ScoreBat highlight extractor — fetches from free API
// Resolves ScoreBat embeds to underlying video URLs (usually YouTube)

import type { Match, Highlight, ExtractorResult, HighlightExtractor } from '../types';
import { resolveCompetitionCode, matchIdFromHighlight } from '@topbin/matching';
import { extractEmbedId, resolveVideos, resolveMatchPage, buildEmbed, extractMatchSlugs } from '@topbin/scorebat';

const API_URL = 'https://www.scorebat.com/video-api/v1/';

interface ScorebatVideo {
  title: string;
  embed: string;
}

interface ScorebatItem {
  title: string;
  embed: string;
  url: string;
  thumbnail: string;
  date: string;
  side1: { name: string };
  side2: { name: string };
  competition: { name: string; id: number };
  videos: ScorebatVideo[];
}

function parseLeague(competitionName: string): string {
  const stripped = competitionName.replace(/^[A-Z]+:\s*/, '');
  return stripped || 'Unknown';
}

export class ScorebatExtractor implements HighlightExtractor {
  async extract(matches: Match[]): Promise<ExtractorResult<Highlight>> {
    try {
      const res = await fetch(API_URL, {
        headers: { 'User-Agent': 'FootLama/1.0' },
        signal: AbortSignal.timeout(10000),
      });

      if (!res.ok) {
        throw new Error(`ScoreBat API error: ${res.status}`);
      }

      const data = (await res.json()) as ScorebatItem[];

      // Extract embed IDs for resolution
      const embedIdMap = new Map<number, string>();
      for (let i = 0; i < data.length; i++) {
        const embedHtml = data[i].videos?.[0]?.embed || data[i].embed;
        const embedId = extractEmbedId(embedHtml);
        if (embedId) embedIdMap.set(i, embedId);
      }

      // Resolve all embeds to underlying video URLs
      const uniqueIds = [...new Set(embedIdMap.values())];
      const resolved = await resolveVideos(uniqueIds);

      // For items without embed IDs, try match page resolution as fallback
      const matchPageResults = new Map<number, { embedUrl: string; watchUrl: string }>();
      const matchPageItems: { idx: number; url: string }[] = [];
      for (let i = 0; i < data.length; i++) {
        if (!embedIdMap.has(i) && extractMatchSlugs(data[i].url)) {
          matchPageItems.push({ idx: i, url: data[i].url });
        }
      }
      if (matchPageItems.length > 0) {
        const results = await Promise.allSettled(
          matchPageItems.map(async ({ idx, url }) => {
            const videos = await resolveMatchPage(url);
            const yt = videos.find(v => v.serviceCode === 'bt');
            if (yt) {
              matchPageResults.set(idx, {
                embedUrl: `https://www.youtube.com/embed/${yt.sourceId}?rel=0&modestbranding=1&playsinline=1&showinfo=0&iv_load_policy=3&disablekb=1&autoplay=1&mute=1`,
                watchUrl: `https://www.youtube.com/watch?v=${yt.sourceId}`,
              });
            }
          })
        );
      }

      let resolvedCount = 0;
      const highlights: Highlight[] = data.map((item, idx) => {
        const league = parseLeague(item.competition.name);
        const leagueCode = resolveCompetitionCode(league) || undefined;
        const originalEmbed = item.videos?.[0]?.embed || item.embed;
        const publishedAt = new Date(item.date).toISOString();

        const matchKey = matchIdFromHighlight({
          homeTeam: item.side1.name,
          awayTeam: item.side2.name,
          publishedAt,
          league,
          leagueCode,
        }) ?? undefined;

        // Try to use the resolved underlying video instead of ScoreBat embed
        let videoEmbed = originalEmbed;
        let videoEmbedFallback: string | undefined;
        let videoUrl: string = item.url;
        const embedId = embedIdMap.get(idx);
        if (embedId) {
          const video = resolved.get(embedId);
          if (video) {
            const directEmbed = buildEmbed(video.embedUrl);
            if (directEmbed) {
              videoEmbedFallback = originalEmbed; // keep ScoreBat embed for geo-restricted fallback
              videoEmbed = directEmbed;
              videoUrl = video.watchUrl;
              resolvedCount++;
            } else if (video.watchUrl) {
              // Non-YouTube/Dailymotion video — use the resolved URL directly
              // so the frontend can play it (streamff, streamable, etc.) or link out,
              // instead of showing ScoreBat's "Watch on ScoreBat" embed wrapper
              videoUrl = video.watchUrl;
              videoEmbed = originalEmbed; // keep ScoreBat embed as last resort
              resolvedCount++;
            }
          }
        }

        // Fallback: match page resolution found a YouTube video
        if (videoUrl === item.url && matchPageResults.has(idx)) {
          const mp = matchPageResults.get(idx)!;
          const mpEmbed = buildEmbed(mp.embedUrl);
          if (mpEmbed) {
            videoEmbed = mpEmbed;
            videoEmbedFallback = originalEmbed || undefined;
            videoUrl = mp.watchUrl;
            resolvedCount++;
          }
        }

        return {
          source: 'scorebat' as const,
          title: item.title,
          home_team: item.side1.name,
          away_team: item.side2.name,
          video_url: videoUrl,
          video_embed: videoEmbed,
          video_embed_fallback: videoEmbedFallback,
          thumbnail_url: item.thumbnail || undefined,
          match_key: matchKey,
          published_at: publishedAt,
          league,
          league_code: leagueCode,
        };
      });

      console.log(`[ScorebatExtractor] Resolved ${resolvedCount}/${data.length} embeds to direct video URLs`);

      // Build resolvedEmbeds map for KV pre-warming at ingest time
      const resolvedEmbeds = new Map<string, { embedUrl: string; watchUrl: string; service: string }>();
      for (const [id, video] of resolved.entries()) {
        if (video) {
          resolvedEmbeds.set(id, { embedUrl: video.embedUrl, watchUrl: video.watchUrl, service: video.service });
        }
      }

      return {
        data: highlights,
        raw: data,
        source: 'scorebat',
        extractedAt: new Date().toISOString(),
        resolvedEmbeds,
      };
    } catch (error) {
      console.error('[ScorebatExtractor] Error:', error);
      return {
        data: [],
        raw: null,
        source: 'scorebat',
        extractedAt: new Date().toISOString(),
      };
    }
  }
}
