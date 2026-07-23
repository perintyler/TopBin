// YouTube Search API highlight extractor (shorts only)

import { fetchHighlightsForMatches, searchResultToHighlight, type MatchForSearch } from '@topbin/youtube';
import { matchIdFromHighlight } from '@topbin/matching';
import type { Highlight, Match } from '../types';

function ytHighlightToHighlight(h: ReturnType<typeof searchResultToHighlight>): Highlight {
  const matchKey = matchIdFromHighlight({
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
    league: h.league,
    league_code: h.leagueCode,
    youtube_id: h.id,
  };
}

export async function extractYouTubeSearchHighlights(
  matches: Match[],
  apiKey: string,
): Promise<{ highlights: Highlight[] }> {
  const finished = matches.filter(m => m.status === 'FINISHED');
  if (finished.length === 0) return { highlights: [] };

  const matchInputs: MatchForSearch[] = finished.map(m => ({
    homeTeam: m.home_team,
    awayTeam: m.away_team,
    homeScore: m.home_score ?? undefined,
    awayScore: m.away_score ?? undefined,
    utcDate: m.utc_date,
    competition: m.competition,
    competitionCode: m.competition_code,
    status: m.status,
  }));

  console.log(`[youtube-search] Searching shorts for ${finished.length} matches`);

  const results = await fetchHighlightsForMatches(matchInputs, { apiKey, shorts: true });

  console.log(`[youtube-search] Found ${results.length} shorts`);

  return { highlights: results.map(ytHighlightToHighlight) };
}
