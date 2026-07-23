/**
 * Deduplication and filtering — merge tweet sources, keep recent videos only.
 */

import type { ParsedTweet } from './types';

export function filterVideoTweets(
  timelineTweets: ParsedTweet[],
  highlightTweets: ParsedTweet[],
  since: Date,
  seenIds: Set<string>,
): ParsedTweet[] {
  // Deduplicate by tweet ID, preferring timeline version
  const tweetMap = new Map<string, ParsedTweet>();
  for (const t of highlightTweets) tweetMap.set(t.tweetId, t);
  for (const t of timelineTweets) tweetMap.set(t.tweetId, t);

  return Array.from(tweetMap.values()).filter(tweet => {
    const tweetDate = new Date(tweet.createdAt);
    if (tweetDate < since) return false;
    if (!tweet.videoUrl) return false;
    const id = `twitter-${tweet.tweetId}`;
    if (seenIds.has(id)) return false;
    seenIds.add(id);
    return true;
  });
}
