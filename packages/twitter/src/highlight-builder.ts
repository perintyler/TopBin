/**
 * Build TwitterHighlight objects from parsed tweets + match results.
 */

import type { TwitterHighlight, TweetMatchResult, ParsedTweet } from './types';

export function extractTitle(text: string, account: string): string {
  const lines = text.split('\n');
  const skipPatterns = [
    /^@/,
    /^·$/,
    /^\d+[hms]$/,
    /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d+$/i,
    /^Pinned$/i,
    /^Show more$/i,
    /^\d+\s*(replies|reposts|likes|views|bookmarks)/i,
    /^Reply$/i, /^Repost$/i, /^Like$/i, /^Bookmark$/i, /^Share$/i,
    /^From\s/i,
    /^Embedded video$/i,
    /^Play Video$/i,
    /^Image$/i,
    /^\d+$/,
    /^\d[\d,.]*$/,
    /^\d[\d.,]*[KMB]$/i,
  ];

  const DISPLAY_NAME_SKIP = new Set([
    'goal', 'premier league', 'laliga', 'serie a', 'bundesliga', 'ligue 1',
    'champions league', 'europa league', 'mls', 'fifa', 'onefootball',
    'b/r football', 'espn fc', '433', 'sky football', 'conmebol',
    'caf', 'nwsl', 'uwcl', 'wsl',
  ]);

  const contentLines = lines.filter(l => {
    const trimmed = l.trim();
    if (!trimmed) return false;
    if (trimmed.toLowerCase() === account.toLowerCase()) return false;
    if (DISPLAY_NAME_SKIP.has(trimmed.toLowerCase())) return false;
    if (skipPatterns.some(p => p.test(trimmed))) return false;
    if (trimmed.startsWith('http')) return false;
    return true;
  });

  const title = contentLines.slice(0, 3).join(' ').slice(0, 200);
  return title || `Highlight from @${account}`;
}

export function buildHighlight(
  tweet: ParsedTweet,
  match: TweetMatchResult,
  account: string,
): TwitterHighlight {
  return {
    id: `twitter-${tweet.tweetId}`,
    title: extractTitle(tweet.text, account),
    homeTeam: match.home,
    awayTeam: match.away,
    homeScore: match.homeScore,
    awayScore: match.awayScore,
    league: match.league,
    videoUrl: tweet.videoUrl!,
    videoEmbed: `<iframe src="https://platform.twitter.com/embed/Tweet.html?id=${tweet.tweetId}" allow="autoplay" style="width:100%;height:100%;border:none"></iframe>`,
    thumbnailUrl: tweet.thumbnailUrl,
    publishedAt: new Date(tweet.createdAt).toISOString(),
    source: 'twitter',
    sourceAccount: account,
    durationSeconds: tweet.durationSeconds,
    playback: tweet.playback,
  };
}
