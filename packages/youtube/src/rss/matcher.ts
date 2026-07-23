/**
 * Matches YouTube RSS video entries to football matches.
 * Uses fuzzy team name matching to connect video titles to games.
 */

import type { RSSVideoEntry } from './parser.js';
import type { VideoDetails } from '../duration.js';
import { titleContainsTeam } from '../team-names.js';

export interface MatchInput {
  id: string;
  homeTeam: string;
  awayTeam: string;
  utcDate: string;
  competitionCode: string;
  competition?: string;
  homeScore?: number;
  awayScore?: number;
  status?: string;
}

export interface MatchedVideo {
  video: RSSVideoEntry;
  match: MatchInput;
  details?: VideoDetails;
  score: number;
}

function daysAfterMatch(matchDate: string, publishedAt: string): number {
  const match = new Date(matchDate).getTime();
  const published = new Date(publishedAt).getTime();
  return (published - match) / (1000 * 60 * 60 * 24);
}

/** Score a video as a potential highlight for a match */
function scoreVideo(
  video: RSSVideoEntry,
  match: MatchInput,
  details?: VideoDetails,
  opts?: { shorts?: boolean },
): number {
  const titleLower = video.title.toLowerCase();
  let score = 0;

  // Both team names in title
  if (titleContainsTeam(video.title, match.homeTeam)) score += 20;
  if (titleContainsTeam(video.title, match.awayTeam)) score += 20;

  // "highlights" keyword
  if (titleLower.includes('highlight')) score += 10;
  if (titleLower.includes('extended')) score += 5;

  // "goals" keyword (common in shorts)
  if (titleLower.includes('goal')) score += 5;

  // Score in title (e.g. "3-1") — strong signal it's a highlights video
  if (/\d+\s*[-–]\s*\d+/.test(video.title)) score += 5;

  // Duration sweet spot
  if (details) {
    const secs = details.durationSeconds;
    const mins = secs / 60;
    if (opts?.shorts) {
      if (secs >= 15 && secs <= 60) score += 10;
      else if (secs > 0 && secs < 15) score += 3;
    } else {
      if (mins >= 5 && mins <= 20) score += 10;
      else if (mins >= 3 && mins < 5) score += 5;
      else if (mins > 20 && mins <= 30) score += 3;
    }
  }

  // Published within 48h of match
  const matchDate = match.utcDate.split('T')[0];
  const daysDiff = daysAfterMatch(matchDate, video.publishedAt);
  if (daysDiff >= 0 && daysDiff <= 2) score += 10;
  if (daysDiff < -0.25) score -= 50; // published before match — likely preview

  // View count bonus (log scale)
  if (details && details.viewCount > 0) {
    score += Math.min(10, Math.floor(Math.log10(details.viewCount)));
  }

  return score;
}

/**
 * Match RSS video entries to a list of football matches.
 * Returns the best video for each match (if any meet minimum score).
 */
export function matchVideosToGames(
  videos: RSSVideoEntry[],
  matches: MatchInput[],
  detailsMap: Map<string, VideoDetails>,
  opts?: { shorts?: boolean; minScore?: number },
): MatchedVideo[] {
  const minScore = opts?.minScore ?? 30;
  const finishedMatches = matches.filter(m => m.status === 'FINISHED');
  const results: MatchedVideo[] = [];

  for (const match of finishedMatches) {
    const matchDate = match.utcDate.split('T')[0];
    let bestVideo: MatchedVideo | null = null;

    for (const video of videos) {
      // Quick date check: video must be published within -1 to +4 days of match
      const daysDiff = daysAfterMatch(matchDate, video.publishedAt);
      if (daysDiff < -1 || daysDiff > 4) continue;

      // Must contain both team names for a confident match
      const hasHome = titleContainsTeam(video.title, match.homeTeam);
      const hasAway = titleContainsTeam(video.title, match.awayTeam);
      if (!hasHome || !hasAway) continue;

      const details = detailsMap.get(video.videoId);

      // For shorts, skip videos > 60s. For long-form, skip videos < 60s or > 30min.
      if (details) {
        if (opts?.shorts && details.durationSeconds > 60) continue;
        if (!opts?.shorts && details.durationSeconds > 0 && details.durationSeconds < 60) continue;
        if (!opts?.shorts && details.durationSeconds > 1800) continue;
      }

      const s = scoreVideo(video, match, details, opts);
      if (s >= minScore && (!bestVideo || s > bestVideo.score)) {
        bestVideo = { video, match, details, score: s };
      }
    }

    if (bestVideo) {
      results.push(bestVideo);
    }
  }

  return results;
}
