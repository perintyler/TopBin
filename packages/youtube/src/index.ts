/**
 * @topbin/youtube
 *
 * YouTube highlight discovery with two strategies:
 *   - RSS: Free RSS feeds from trusted channels (~0 quota). Primary method.
 *   - Search: YouTube Search API (~100 quota/search). Fallback for gaps.
 *
 * Shared utilities (duration parsing, team name matching) used by both.
 */

// Shared utilities
export { type VideoDetails, parseDuration, formatDuration, fetchVideoDetails } from './duration.js';
export { normalizeTeamName, namesMatch, titleContainsTeam } from './team-names.js';

// RSS module
export {
  type YouTubeChannel, CHANNELS, getAllChannels, getChannelsForLeague, rssUrl,
  type RSSVideoEntry, parseRSSFeed, fetchRSSFeed, fetchAllFeeds,
  type MatchInput, type MatchedVideo, matchVideosToGames,
} from './rss/index.js';

// Search module
export {
  type SearchOptions, type SearchResult, type SearchHighlight, type MatchForSearch,
  searchGameHighlights, searchResultToHighlight, fetchHighlightsForMatches,
} from './search/index.js';

// RSS high-level API
import { getAllChannels, getChannelsForLeague } from './rss/index.js';
import { fetchAllFeeds, type RSSVideoEntry } from './rss/parser.js';
import { fetchVideoDetails } from './duration.js';
import { matchVideosToGames, type MatchInput, type MatchedVideo } from './rss/matcher.js';
import { titleContainsTeam } from './team-names.js';

export interface Highlight {
  id: string;
  matchKey?: string;
  title: string;
  homeTeam: string;
  awayTeam: string;
  league?: string;
  leagueCode?: string;
  videoUrl: string;
  videoEmbed: string;
  thumbnailUrl?: string;
  matchDate?: string;
  publishedAt: string;
  source: 'youtube' | 'youtube-shorts';
  duration?: string;
  durationSeconds?: number;
  regionRestriction?: { allowed?: string[]; blocked?: string[] };
  views?: number;
  homeScore?: number;
  awayScore?: number;
}

function matchedVideoToHighlight(mv: MatchedVideo, shorts: boolean): Highlight {
  const v = mv.video;
  return {
    id: shorts ? `youtube-shorts-${v.videoId}` : `youtube-${v.videoId}`,
    matchKey: mv.match.id,
    regionRestriction: { allowed: mv.details?.regionAllowed, blocked: mv.details?.regionBlocked },
    title: v.title,
    homeTeam: mv.match.homeTeam,
    awayTeam: mv.match.awayTeam,
    league: mv.match.competition,
    leagueCode: mv.match.competitionCode,
    videoUrl: `https://www.youtube.com/watch?v=${v.videoId}`,
    videoEmbed: `<iframe width="560" height="315" src="https://www.youtube.com/embed/${v.videoId}" frameborder="0" allowfullscreen></iframe>`,
    thumbnailUrl: v.thumbnailUrl,
    matchDate: mv.match.utcDate.split('T')[0],
    publishedAt: v.publishedAt,
    source: shorts ? 'youtube-shorts' : 'youtube',
    duration: mv.details?.duration,
    durationSeconds: mv.details?.durationSeconds,
    views: mv.details?.viewCount,
    homeScore: mv.match.homeScore,
    awayScore: mv.match.awayScore,
  };
}

export interface FindHighlightsOptions {
  matches: MatchInput[];
  apiKey: string;
  shorts?: boolean;
  leagues?: string[];
  fetchFn?: typeof fetch;
}

export interface FindHighlightsResult {
  highlights: Highlight[];
  feedErrors: string[];
  videosScanned: number;
  quotaUsed: number;
}

/**
 * Find YouTube highlights via RSS feeds.
 * Quota cost: ~1 unit per 50 candidate videos (for duration lookup).
 */
export async function findHighlights(opts: FindHighlightsOptions): Promise<FindHighlightsResult> {
  const { matches, apiKey, shorts = false, leagues, fetchFn } = opts;

  if (matches.length === 0) {
    return { highlights: [], feedErrors: [], videosScanned: 0, quotaUsed: 0 };
  }

  let channels = leagues?.length
    ? [...new Set(leagues.flatMap(l => getChannelsForLeague(l)))].sort((a, b) => b.priority - a.priority)
    : getAllChannels();

  const seen = new Set<string>();
  channels = channels.filter(c => {
    if (seen.has(c.channelId)) return false;
    seen.add(c.channelId);
    return true;
  });

  const label = shorts ? 'youtube-shorts-rss' : 'youtube-rss';
  console.log(`[${label}] Fetching RSS from ${channels.length} channels for ${matches.length} matches`);

  const { entries, errors } = await fetchAllFeeds(channels.map(c => c.channelId), fetchFn);
  console.log(`[${label}] Got ${entries.length} videos from RSS feeds (${errors.length} feed errors)`);

  if (entries.length === 0) {
    return { highlights: [], feedErrors: errors, videosScanned: 0, quotaUsed: 0 };
  }

  const candidates = preFilterCandidates(entries, matches);
  console.log(`[${label}] ${candidates.length} candidate videos after title pre-filter`);

  if (candidates.length === 0) {
    return { highlights: [], feedErrors: errors, videosScanned: entries.length, quotaUsed: 0 };
  }

  const candidateIds = candidates.map(c => c.videoId);
  const detailsMap = await fetchVideoDetails(candidateIds, apiKey, fetchFn);
  const quotaUsed = Math.ceil(candidateIds.length / 50);
  console.log(`[${label}] Fetched details for ${detailsMap.size} videos (${quotaUsed} quota units)`);

  const matched = matchVideosToGames(candidates, matches, detailsMap, { shorts });
  console.log(`[${label}] Matched ${matched.length}/${matches.filter(m => m.status === 'FINISHED').length} matches`);

  const highlights = matched.map(mv => matchedVideoToHighlight(mv, shorts));
  return { highlights, feedErrors: errors, videosScanned: entries.length, quotaUsed };
}

function preFilterCandidates(entries: RSSVideoEntry[], matches: MatchInput[]): RSSVideoEntry[] {
  const teamNames = new Set<string>();
  for (const m of matches) {
    teamNames.add(m.homeTeam);
    teamNames.add(m.awayTeam);
  }
  return entries.filter(entry => {
    for (const team of teamNames) {
      if (titleContainsTeam(entry.title, team)) return true;
    }
    return false;
  });
}
