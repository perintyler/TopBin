// YouTube RSS highlight extractor

import { findHighlights, type MatchInput, type Highlight as YTHighlight } from '@topbin/youtube';
import { matchIdFromHighlight } from '@topbin/matching';
import type { Highlight, Match } from '../types';

function ytHighlightToHighlight(h: YTHighlight): Highlight {
  const matchKey = h.matchKey ?? matchIdFromHighlight({
    homeTeam: h.homeTeam,
    awayTeam: h.awayTeam,
    matchDate: h.matchDate,
    publishedAt: h.publishedAt,
    league: h.league,
    leagueCode: h.leagueCode,
  });

  return {
    source: h.source,
    title: h.title,
    home_team: h.homeTeam,
    away_team: h.awayTeam,
    home_score: h.homeScore,
    away_score: h.awayScore,
    video_url: h.videoUrl,
    video_embed: h.videoEmbed,
    thumbnail_url: h.thumbnailUrl,
    match_key: matchKey ?? undefined,
    match_date: h.matchDate,
    published_at: h.publishedAt,
    duration_seconds: h.durationSeconds,
    regionRestriction: h.regionRestriction,
    league: h.league,
    league_code: h.leagueCode,
    youtube_id: h.id,
  };
}

export async function extractYouTubeRSSHighlights(
  matches: Match[],
  apiKey: string,
  shorts = false,
): Promise<{ highlights: Highlight[]; quotaUsed: number }> {
  const finished = matches.filter(m => m.status === 'FINISHED');
  if (finished.length === 0) {
    return { highlights: [], quotaUsed: 0 };
  }

  const matchInputs: MatchInput[] = finished.map(m => ({
    id: m.match_key,
    homeTeam: m.home_team,
    awayTeam: m.away_team,
    homeScore: m.home_score ?? 0,
    awayScore: m.away_score ?? 0,
    utcDate: m.utc_date,
    competition: m.competition,
    competitionCode: m.competition_code,
    status: m.status,
  }));

  const leagues = [...new Set(finished.map(m => m.competition_code).filter(Boolean))];
  const label = shorts ? 'youtube-shorts-rss' : 'youtube-rss';
  console.log(`[${label}] Fetching for ${finished.length} matches across: ${leagues.join(', ')}`);

  const result = await findHighlights({
    matches: matchInputs,
    apiKey,
    shorts,
    leagues,
  });

  console.log(`[${label}] Found ${result.highlights.length} highlights, scanned ${result.videosScanned} videos, ${result.quotaUsed} quota`);

  if (result.feedErrors.length > 0) {
    console.warn(`[${label}] Feed errors: ${result.feedErrors.slice(0, 3).join(', ')}`);
  }

  return {
    highlights: result.highlights.map(ytHighlightToHighlight),
    quotaUsed: result.quotaUsed,
  };
}
