/**
 * Reply-based enrichment — fetches top replies for unresolved tweets
 * and extracts match info from the aggregated reply text.
 */

import type { ParsedTweet, TweetMatchResult } from './types';
import { getTweetReplies } from './api-client';
import { extractMatchFromTweet } from './extraction';

const MAX_REPLY_FETCHES = 5;

export interface TweetWithMatch {
  tweet: ParsedTweet;
  match: TweetMatchResult;
}

export async function enrichFromReplies(
  results: TweetWithMatch[],
  account: string,
): Promise<number> {
  const needsReplies = results
    .map((r, i) => ({ ...r, index: i }))
    .filter(r => r.match.home === 'Unknown' || r.match.away === 'Unknown');

  if (needsReplies.length === 0) return 0;

  // Cap parallel fetches to stay within rate limits
  const batch = needsReplies.slice(0, MAX_REPLY_FETCHES);
  let enriched = 0;

  await Promise.all(
    batch.map(async ({ tweet, match, index }) => {
      const replies = await getTweetReplies(tweet.tweetId, 10);
      if (replies.length === 0) return;

      // Aggregate all reply text, hashtags, and mentions for extraction
      const allText = replies.map(r => r.text).join('\n');
      const allHashtags = replies.flatMap(r => r.hashtags);
      const allMentions = replies.flatMap(r => r.mentions);

      const replyMatch = extractMatchFromTweet({
        text: allText,
        hashtags: allHashtags,
        mentions: allMentions,
        account,
      });

      const before = `${match.home}:${match.away}`;

      // Merge: fill in missing fields from replies
      if (match.home === 'Unknown' && replyMatch.home !== 'Unknown') {
        match.home = replyMatch.home;
        match.homeScore = replyMatch.homeScore;
      }
      if (match.away === 'Unknown' && replyMatch.away !== 'Unknown') {
        match.away = replyMatch.away;
        match.awayScore = replyMatch.awayScore;
      }
      if (match.league === 'Unknown' && replyMatch.league !== 'Unknown') {
        match.league = replyMatch.league;
      }
      results[index].match = match;

      if (`${match.home}:${match.away}` !== before) enriched++;
    }),
  );

  if (enriched > 0) {
    console.log(`[twitter-api] @${account}: replies enriched ${enriched}/${batch.length} tweets`);
  }

  return enriched;
}
