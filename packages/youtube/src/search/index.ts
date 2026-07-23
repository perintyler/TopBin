/**
 * YouTube Search API client for finding football highlights.
 * Uses ~100 quota units per search. Prefer RSS module when possible.
 */

import { parseDuration, formatDuration, type VideoDetails } from '../duration.js';

export interface SearchOptions {
  homeTeam: string;
  awayTeam: string;
  date?: string;
  league?: string;
  maxResults?: number;
  shorts?: boolean;
  apiKey: string;
  fetchFn?: typeof fetch;
}

export interface SearchResult {
  videoId: string;
  title: string;
  channel: string;
  videoUrl: string;
  embedHtml: string;
  thumbnailUrl?: string;
  publishedAt: string;
  duration?: string;
  durationSeconds?: number;
  viewCount?: number;
  score: number;
}

export interface SearchHighlight {
  id: string;
  title: string;
  homeTeam: string;
  awayTeam: string;
  league: string;
  leagueCode?: string;
  videoUrl: string;
  videoEmbed: string;
  thumbnailUrl?: string;
  matchDate?: string;
  publishedAt: string;
  source: 'youtube' | 'youtube-shorts';
  duration?: string;
  durationSeconds?: number;
  views?: number;
  homeScore?: number;
  awayScore?: number;
}

const TRUSTED_CHANNELS = new Set([
  'nbc sports',
  'sky sports football',
  'sky sports premier league',
  'bt sport',
  'bein sports',
  'espn fc',
  'premier league',
  'laliga',
  'bundesliga',
  'serie a',
  'ligue 1 uber eats',
  'ligue 1',
  'champions league',
  'europa league',
  'footballhighlightspro',
  'all football highlights',
  'sporza',
]);

/** Search YouTube for game highlights */
export async function searchGameHighlights(opts: SearchOptions): Promise<SearchResult[]> {
  const { homeTeam, awayTeam, date, league, maxResults = 5, shorts = false, apiKey, fetchFn = fetch } = opts;

  let query = `"${homeTeam}" "${awayTeam}" highlights`;
  if (shorts) query += ' #shorts';
  if (league) query += ` ${league}`;

  let publishedAfter: string | undefined;
  let publishedBefore: string | undefined;
  if (date) {
    const matchDate = new Date(date + 'T00:00:00Z');
    publishedAfter = matchDate.toISOString();
    publishedBefore = new Date(matchDate.getTime() + 3 * 24 * 60 * 60 * 1000).toISOString();
  }

  const params = new URLSearchParams({
    part: 'snippet',
    q: query,
    type: 'video',
    maxResults: '15',
    order: 'relevance',
    videoDuration: shorts ? 'short' : 'medium',
    key: apiKey,
  });
  if (publishedAfter) params.set('publishedAfter', publishedAfter);
  if (publishedBefore) params.set('publishedBefore', publishedBefore);

  try {
    const searchRes = await fetchFn(
      `https://www.googleapis.com/youtube/v3/search?${params}`,
      { signal: AbortSignal.timeout(10_000) },
    );
    if (!searchRes.ok) {
      const text = await searchRes.text();
      console.error(`[youtube-search] Search API error ${searchRes.status}: ${text.slice(0, 200)}`);
      return [];
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const searchData = await searchRes.json() as any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: any[] = searchData.items || [];
    if (items.length === 0) return [];

    // Fetch video details (duration, view count)
    const videoIds = items.map((i: { id: { videoId: string } }) => i.id.videoId);
    const detailsMap = await fetchSearchVideoDetails(videoIds, apiKey, fetchFn);

    // Score and rank
    const homeLower = homeTeam.toLowerCase();
    const awayLower = awayTeam.toLowerCase();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const results: SearchResult[] = items.map((item: any) => {
      const titleLower = item.snippet.title.toLowerCase();
      const channelLower = item.snippet.channelTitle.toLowerCase();
      const details = detailsMap.get(item.id.videoId);
      const thumb = item.snippet.thumbnails.high?.url
        || item.snippet.thumbnails.medium?.url
        || item.snippet.thumbnails.default?.url;

      let score = 0;
      if (titleLower.includes(homeLower)) score += 20;
      if (titleLower.includes(awayLower)) score += 20;
      if (titleLower.includes('highlight')) score += 10;
      if (titleLower.includes('extended')) score += 5;
      if (TRUSTED_CHANNELS.has(channelLower)) score += 15;

      if (details) {
        const mins = details.durationSeconds / 60;
        if (shorts) {
          if (details.durationSeconds >= 30 && details.durationSeconds <= 60) score += 10;
          else if (details.durationSeconds > 0 && details.durationSeconds < 30) score += 5;
        } else {
          if (mins >= 5 && mins <= 20) score += 10;
          else if (mins >= 3 && mins < 5) score += 5;
          else if (mins > 20 && mins <= 30) score += 3;
        }
      }

      if (date) {
        const matchTime = new Date(date + 'T00:00:00Z').getTime();
        const publishedTime = new Date(item.snippet.publishedAt).getTime();
        const hoursDiff = (publishedTime - matchTime) / (1000 * 60 * 60);
        if (hoursDiff >= 0 && hoursDiff <= 48) score += 10;
        if (hoursDiff < -6) score -= 50;
      }

      if (details && details.viewCount > 0) {
        score += Math.min(10, Math.floor(Math.log10(details.viewCount)));
      }

      return {
        videoId: item.id.videoId,
        title: item.snippet.title,
        channel: item.snippet.channelTitle,
        videoUrl: `https://www.youtube.com/watch?v=${item.id.videoId}`,
        embedHtml: `<iframe width="560" height="315" src="https://www.youtube.com/embed/${item.id.videoId}" frameborder="0" allowfullscreen></iframe>`,
        thumbnailUrl: thumb,
        publishedAt: item.snippet.publishedAt,
        duration: details?.duration,
        durationSeconds: details?.durationSeconds,
        viewCount: details?.viewCount,
        score,
      };
    });

    results.sort((a, b) => b.score - a.score);
    console.log(`[youtube-search] "${homeTeam} vs ${awayTeam}" → ${results.length} results`);
    return results.slice(0, maxResults);
  } catch (err) {
    console.error('[youtube-search] Search failed:', err instanceof Error ? err.message : err);
    return [];
  }
}

/** Convert a SearchResult to a highlight for DB storage */
export function searchResultToHighlight(
  r: SearchResult,
  opts: { homeTeam: string; awayTeam: string; date?: string; league?: string; leagueCode?: string; shorts?: boolean },
): SearchHighlight {
  return {
    id: `youtube-${r.videoId}`,
    title: r.title,
    homeTeam: opts.homeTeam,
    awayTeam: opts.awayTeam,
    league: opts.league || 'Unknown',
    leagueCode: opts.leagueCode,
    videoUrl: r.videoUrl,
    videoEmbed: r.embedHtml,
    thumbnailUrl: r.thumbnailUrl,
    matchDate: opts.date,
    publishedAt: r.publishedAt,
    source: opts.shorts ? 'youtube-shorts' : 'youtube',
    duration: r.duration,
    durationSeconds: r.durationSeconds,
    views: r.viewCount,
  };
}

export interface MatchForSearch {
  homeTeam: string;
  awayTeam: string;
  utcDate: string;
  competitionCode: string;
  competition?: string;
  homeScore?: number;
  awayScore?: number;
  status?: string;
}

/** Search YouTube for highlights of each finished match */
export async function fetchHighlightsForMatches(
  matches: MatchForSearch[],
  opts: { apiKey: string; shorts?: boolean; competitionNames?: Record<string, string>; fetchFn?: typeof fetch },
): Promise<SearchHighlight[]> {
  const { apiKey, shorts = false, competitionNames = {}, fetchFn } = opts;
  const label = shorts ? 'shorts' : 'long';
  const finished = matches.filter(m => m.status === 'FINISHED');
  if (finished.length === 0) {
    console.log(`[youtube-${label}] No finished matches to search`);
    return [];
  }
  console.log(`[youtube-${label}] Searching for ${finished.length} finished matches`);

  const highlights: SearchHighlight[] = [];
  for (const match of finished) {
    const date = match.utcDate.split('T')[0];
    const leagueName = competitionNames[match.competitionCode] || match.competition || '';
    try {
      const results = await searchGameHighlights({
        homeTeam: match.homeTeam,
        awayTeam: match.awayTeam,
        date,
        league: leagueName,
        maxResults: 1,
        shorts,
        apiKey,
        fetchFn,
      });
      if (results.length > 0) {
        const highlight = searchResultToHighlight(results[0], {
          homeTeam: match.homeTeam,
          awayTeam: match.awayTeam,
          date,
          league: leagueName,
          leagueCode: match.competitionCode,
          shorts,
        });
        highlight.homeScore = match.homeScore;
        highlight.awayScore = match.awayScore;
        highlights.push(highlight);
        console.log(`[youtube-${label}] ${match.homeTeam} vs ${match.awayTeam} → "${results[0].title}" (score: ${results[0].score}, ${results[0].durationSeconds ?? '?'}s)`);
      } else {
        console.log(`[youtube-${label}] ${match.homeTeam} vs ${match.awayTeam} → no results`);
      }
    } catch (err) {
      console.error(`[youtube-${label}] Failed for ${match.homeTeam} vs ${match.awayTeam}:`, err instanceof Error ? err.message : err);
    }
    await new Promise(r => setTimeout(r, 200));
  }
  console.log(`[youtube-${label}] Found ${highlights.length}/${finished.length} highlights`);
  return highlights;
}

async function fetchSearchVideoDetails(
  videoIds: string[],
  apiKey: string,
  fetchFn: typeof fetch = fetch,
): Promise<Map<string, VideoDetails>> {
  const results = new Map<string, VideoDetails>();
  if (videoIds.length === 0) return results;

  const params = new URLSearchParams({
    part: 'contentDetails,statistics',
    id: videoIds.join(','),
    key: apiKey,
  });

  try {
    const res = await fetchFn(
      `https://www.googleapis.com/youtube/v3/videos?${params}`,
      { signal: AbortSignal.timeout(10_000) },
    );
    if (res.ok) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await res.json() as any;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const v of data.items || []) {
        const secs = v.contentDetails ? parseDuration(v.contentDetails.duration) : 0;
        results.set(v.id, {
          videoId: v.id,
          durationSeconds: secs,
          duration: formatDuration(secs),
          viewCount: v.statistics ? parseInt(v.statistics.viewCount) || 0 : 0,
        });
      }
    }
  } catch (err) {
    console.warn('[youtube-search] Failed to fetch video details:', err instanceof Error ? err.message : err);
  }

  return results;
}
