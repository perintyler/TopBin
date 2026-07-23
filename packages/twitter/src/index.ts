// Types
export type {
  TweetContext,
  TweetMatchResult,
  TwitterHighlight,
  TimeWindow,
  TwitterAccountConfig,
  TwitterConfig,
  ParsedTweet,
} from './types';

// API client
export {
  getUserTweets,
  getUserHighlightsTweets,
  getTweetReplies,
  searchTweets,
  resolveUserId,
  parseTweetEntry,
  ensureQueryIds,
  setTwitterBearerToken,
} from './api-client';

// Content filtering
export { isHighlightTweet } from './content-filter';

// Dedup & filtering
export { filterVideoTweets } from './dedup';

// Extraction
export { extractMatchFromTweet } from './extraction';

// Enrichment
export { enrichFromReplies } from './enrichment';
export type { TweetWithMatch } from './enrichment';

// LLM fallback
export { extractMatchesFromTweetsBatch, setAnthropicApiKey } from './llm';

// Highlight builder
export { extractTitle, buildHighlight } from './highlight-builder';

// Orchestrator
export { fetchTwitterApiHighlights } from './orchestrator';

// Data
export { HANDLE_TO_TEAM, SKIP_HANDLES, ACCOUNT_LEAGUE, HASHTAG_LEAGUE } from './data/handles';
export { KNOWN_TEAMS } from './data/known-teams';
export type { KnownTeamPattern } from './data/known-teams';
