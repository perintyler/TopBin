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

const NON_HIGHLIGHT_RE =
  /\b(press\s+conference|presser|preview|pre[- ]?match|podcast|watchalong|watch\s+live|training|arrivals?|classic\s+highlights?|on\s+this\s+day|throwback|prediction|reaction|panel|debate|ea\s*fc|fifa\s*2\d|u21|u18|women'?s?|wsl|uwcl)\b/i;

const HIGHLIGHT_SIGNAL_RE =
  /\b(highlights?|goals?|extended|recap|resumen|sintesi|scores?|penalties|shootout)\b/i;

function hoursAfterKickoff(matchUtcDate: string, publishedAt: string): number {
  const match = new Date(matchUtcDate).getTime();
  const published = new Date(publishedAt).getTime();
  return (published - match) / (1000 * 60 * 60);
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

  // Score in title (e.g. "3-1") — verify against actual score if known
  const scoreMatch = video.title.match(/\b(\d+)\s*[-–]\s*(\d+)\b/);
  if (scoreMatch) {
    const s1 = parseInt(scoreMatch[1]);
    const s2 = parseInt(scoreMatch[2]);
    if (match.homeScore != null && match.awayScore != null) {
      const matchesScore =
        (s1 === match.homeScore && s2 === match.awayScore) ||
        (s1 === match.awayScore && s2 === match.homeScore);
      score += matchesScore ? 10 : -25;
    } else {
      score += 5;
    }
  }

  // Duration sweet spot
  if (details) {
    const secs = details.durationSeconds;
    const mins = secs / 60;
    if (opts?.shorts) {
      if (secs >= 15 && secs <= 60) score += 10;
      else if (secs > 60 && secs <= 180) score += 6;
      else if (secs > 0 && secs < 15) score += 3;
    } else {
      if (mins >= 5 && mins <= 20) score += 10;
      else if (mins >= 3 && mins < 5) score += 5;
      else if (mins > 20 && mins <= 30) score += 3;
    }
  }

  // Published within 48h after kickoff (using full UTC timestamp)
  const hrs = hoursAfterKickoff(match.utcDate, video.publishedAt);
  if (hrs >= 0 && hrs <= 48) score += 10;
  if (hrs < 0) score -= 50; // published before kickoff — preview/pre-match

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
  const minScore = opts?.minScore ?? 45;
  const finishedMatches = matches.filter(m => m.status === 'FINISHED');
  const results: MatchedVideo[] = [];

  for (const match of finishedMatches) {
    let bestVideo: MatchedVideo | null = null;

    for (const video of videos) {
      // Reject non-highlight/preview/throwback titles up front
      if (NON_HIGHLIGHT_RE.test(video.title)) continue;

      // Require at least one highlight/goal/score signal so bare "Team A vs Team B" previews don't match
      const hasSignal = HIGHLIGHT_SIGNAL_RE.test(video.title) || /\b\d+\s*[-–]\s*\d+\b/.test(video.title);
      if (!hasSignal) continue;

      // Quick date check: video must be published between 0h and +96h of kickoff
      const hrs = hoursAfterKickoff(match.utcDate, video.publishedAt);
      if (!Number.isFinite(hrs) || hrs < 0 || hrs > 96) continue;

      // Must contain both team names for a confident match
      const hasHome = titleContainsTeam(video.title, match.homeTeam);
      const hasAway = titleContainsTeam(video.title, match.awayTeam);
      if (!hasHome || !hasAway) continue;

      const details = detailsMap.get(video.videoId);

      if (!details || !details.durationSeconds || (!opts?.shorts && video.isShort)) continue;
      // Playability & embeddability checks from videos.list status/snippet
      if (details) {
        if (details.embeddable === false) continue;
        if (details.uploadStatus === 'rejected' || details.uploadStatus === 'deleted') continue;
        if (details.privacyStatus === 'private') continue;
        if (details.liveBroadcastContent && details.liveBroadcastContent !== 'none') continue;

        // Shorts: allow up to 180s (YouTube Shorts max since Oct 2024); long-form: 60s..900s
        if (opts?.shorts && (details.durationSeconds > 180 || details.durationSeconds < 5)) continue;
        if (!opts?.shorts && details.durationSeconds > 0 && details.durationSeconds < 60) continue;
        if (!opts?.shorts && details.durationSeconds > 900) continue;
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
