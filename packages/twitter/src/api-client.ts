/**
 * Twitter GraphQL API client — guest-token based, no login required.
 *
 * Uses X's public bearer token + guest token activation to access
 * the GraphQL endpoints. Query IDs are hardcoded with fallback
 * refresh from X's JS bundle when they rotate (404 → refresh).
 *
 * ## Video playback notes
 *
 * Each highlight produces both a `videoUrl` (direct video.twimg.com MP4)
 * and optionally a `videoEmbed` (platform.twitter.com iframe). The direct
 * MP4 is strongly preferred for playback because:
 *
 * - video.twimg.com returns 403 to browsers making direct requests
 *   (referer/origin check), so the MP4 must be served through a
 *   server-side proxy (see src/routes/video.ts).
 * - The embed iframe (platform.twitter.com/embed/Tweet.html) is
 *   unreliable — Twitter changes/breaks it frequently, and it must
 *   be whitelisted in the client's TRUSTED_EMBED_HOSTS to pass
 *   sanitization.
 * - Server-side fetches to video.twimg.com work fine with a plain
 *   User-Agent header and no referer.
 */

import type { ParsedTweet } from './types';
import { logger } from '@topbin/observability';

// ── Constants ──

let BEARER_TOKEN =
  'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';

/** Override the public bearer token (e.g. from Workers env bindings). */
export function setTwitterBearerToken(token: string) {
  BEARER_TOKEN = token;
}

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const RATE_LIMIT_MS = 1000;

// ── Query IDs (hardcoded fallbacks, refreshed proactively from X's JS bundle) ──

let QUERY_ID_USER_BY_SCREEN_NAME = 'IGgvgiOx4QZndDHuD3x9TQ';
let QUERY_ID_USER_TWEETS = 'O0epvwaQPUx-bT9YlqlL6w';
let QUERY_ID_SEARCH_TIMELINE = 'rkp6b4vtR9u7v3naGoOzUQ';
let QUERY_ID_USER_HIGHLIGHTS = 'urOz-DvGvd5FX0HZOezJ-w';
let QUERY_ID_TWEET_DETAIL = 'xIYgDwjboktoFeXe_fgacw';
let queryIdsRefreshed = false;
let queryIdRefreshExhausted = false;
let tweetDetailDisabled = false;

/** Reset per-run circuit breakers so isolate reuse doesn't permanently disable endpoints. */
export function resetTwitterRunState(): void {
  queryIdRefreshExhausted = false;
  tweetDetailDisabled = false;
}

// ── Standard features required by X's GraphQL endpoints ──

const STANDARD_FEATURES: Record<string, boolean> = {
  hidden_profile_subscriptions_enabled: true,
  rweb_tipjar_consumption_enabled: true,
  responsive_web_graphql_exclude_directive_enabled: true,
  verified_phone_label_enabled: false,
  subscriptions_verification_info_is_identity_verified_enabled: true,
  subscriptions_verification_info_verified_since_enabled: true,
  highlights_tweets_tab_ui_enabled: true,
  responsive_web_twitter_article_notes_tab_enabled: true,
  subscriptions_feature_can_gift_premium: true,
  creator_subscriptions_tweet_preview_api_enabled: true,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  responsive_web_graphql_timeline_navigation_enabled: true,
};

const SEARCH_FEATURES: Record<string, boolean> = {
  ...STANDARD_FEATURES,
  articles_preview_enabled: false,
  c9s_tweet_anatomy_moderator_badge_enabled: true,
  communities_web_enable_tweet_community_results_fetch: true,
  creator_subscriptions_quote_tweet_preview_enabled: false,
  freedom_of_speech_not_reach_fetch_enabled: true,
  graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
  longform_notetweets_consumption_enabled: true,
  longform_notetweets_inline_media_enabled: true,
  longform_notetweets_rich_text_read_enabled: true,
  responsive_web_edit_tweet_api_enabled: true,
  responsive_web_enhance_cards_enabled: false,
  responsive_web_media_download_video_enabled: false,
  responsive_web_twitter_article_tweet_consumption_enabled: true,
  rweb_video_timestamps_enabled: true,
  standardized_nudges_misinfo: true,
  tweet_awards_web_tipping_enabled: false,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
  tweet_with_visibility_results_prefer_gql_media_interstitial_enabled: false,
  tweetypie_unmention_optimization_enabled: true,
  view_counts_everywhere_api_enabled: true,
};

// ── Types ──

type OperationName =
  | 'UserByScreenName'
  | 'UserTweets'
  | 'SearchTimeline'
  | 'UserHighlightsTweets'
  | 'TweetDetail';

// ── Rate limiting ──

let lastRequestTime = 0;

async function rateLimit(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastRequestTime;
  if (elapsed < RATE_LIMIT_MS) {
    await new Promise(r => setTimeout(r, RATE_LIMIT_MS - elapsed));
  }
  lastRequestTime = Date.now();
}

// ── Guest token management ──

let guestToken: string | null = null;

async function activateGuestToken(): Promise<string> {
  await rateLimit();
  const res = await fetch('https://api.x.com/1.1/guest/activate.json', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${BEARER_TOKEN}`,
      'User-Agent': USER_AGENT,
    },
  });
  if (!res.ok) {
    throw new Error(`Guest token activation failed: ${res.status} ${res.statusText}`);
  }
  const data = (await res.json()) as { guest_token: string };
  guestToken = data.guest_token;
  logger.info('Twitter guest token activated');
  return guestToken;
}

async function getGuestToken(): Promise<string> {
  if (guestToken) return guestToken;
  return activateGuestToken();
}

// ── Query ID refresh from X's JS bundle ──

async function refreshQueryIds(): Promise<void> {
  if (queryIdsRefreshed || queryIdRefreshExhausted) return;
  try {
    const pageRes = await fetch('https://x.com', {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(10000),
    });
    const html = await pageRes.text();

    // Find all JS bundle URLs (responsive-web/client-web or x-web)
    const bundleUrls: string[] = [];
    const mainJsMatch = html.match(
      /https:\/\/abs\.twimg\.com\/responsive-web\/client-web\/main\.[a-f0-9]+\.js/,
    );
    if (mainJsMatch) bundleUrls.push(mainJsMatch[0]);

    const chunkRe = /https:\/\/abs\.twimg\.com\/(?:responsive-web\/client-web|x-web\/x-web)[^"'\s]*\.js/g;
    let chunkMatch: RegExpExecArray | null;
    while ((chunkMatch = chunkRe.exec(html)) !== null) {
      if (!bundleUrls.includes(chunkMatch[0])) bundleUrls.push(chunkMatch[0]);
    }

    if (bundleUrls.length === 0) {
      queryIdRefreshExhausted = true;
      logger.warn('Twitter query ID refresh: no JS bundle URLs found (disabling further refresh attempts)');
      return;
    }

    const ops: Record<string, string> = {};
    // Match both formats found in X's JS bundles:
    //   "queryId",operationName:"Foo"  (old format)
    //   queryId:"abc123",operationName:"Foo"  (current format)
    const opRe = /queryId:"([a-zA-Z0-9_-]{10,40})",operationName:"(\w+)"/g;

    // Fetch bundles in parallel (limit to 5)
    const fetches = bundleUrls.slice(0, 5).map(async (url) => {
      try {
        const jsRes = await fetch(url, {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(30000),
        });
        const js = await jsRes.text();
        let m: RegExpExecArray | null;
        while ((m = opRe.exec(js)) !== null) {
          ops[m[2]] = m[1];
        }
      } catch {
        // skip failed bundles
      }
    });
    await Promise.all(fetches);

    if (ops.UserByScreenName) QUERY_ID_USER_BY_SCREEN_NAME = ops.UserByScreenName;
    if (ops.UserTweets) QUERY_ID_USER_TWEETS = ops.UserTweets;
    if (ops.SearchTimeline) QUERY_ID_SEARCH_TIMELINE = ops.SearchTimeline;
    if (ops.UserHighlightsTweets) QUERY_ID_USER_HIGHLIGHTS = ops.UserHighlightsTweets;
    if (ops.TweetDetail) QUERY_ID_TWEET_DETAIL = ops.TweetDetail;

    queryIdsRefreshed = true;
    if (Object.keys(ops).length === 0) {
      queryIdRefreshExhausted = true;
    }
    const found = Object.keys(ops).join(', ');
    logger.info('Twitter query IDs refreshed', {
      bundles: bundleUrls.length,
      opsFound: Object.keys(ops).length,
      found,
      SearchTimeline: QUERY_ID_SEARCH_TIMELINE,
      UserTweets: QUERY_ID_USER_TWEETS,
    });
  } catch (err) {
    queryIdRefreshExhausted = true;
    logger.warn('Twitter query ID refresh failed', {
      error_message: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Proactively refresh query IDs from X's JS bundle.
 * Call once before making API requests to avoid the 404 → refresh → retry cycle.
 */
export async function ensureQueryIds(): Promise<void> {
  await refreshQueryIds();
}

// ── GraphQL fetch ──

function getQueryId(operationName: OperationName): string {
  switch (operationName) {
    case 'UserByScreenName':
      return QUERY_ID_USER_BY_SCREEN_NAME;
    case 'UserTweets':
      return QUERY_ID_USER_TWEETS;
    case 'SearchTimeline':
      return QUERY_ID_SEARCH_TIMELINE;
    case 'UserHighlightsTweets':
      return QUERY_ID_USER_HIGHLIGHTS;
    case 'TweetDetail':
      return QUERY_ID_TWEET_DETAIL;
  }
}

async function graphqlFetch(
  operationName: OperationName,
  variables: Record<string, unknown>,
  features: Record<string, boolean>,
  fieldToggles?: Record<string, boolean>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
  const token = await getGuestToken();
  await rateLimit();

  const queryId = getQueryId(operationName);
  const paramsObj: Record<string, string> = {
    variables: JSON.stringify(variables),
    features: JSON.stringify(features),
  };
  if (fieldToggles) paramsObj.fieldToggles = JSON.stringify(fieldToggles);
  const params = new URLSearchParams(paramsObj);

  let url = `https://x.com/i/api/graphql/${queryId}/${operationName}?${params}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${BEARER_TOKEN}`,
    'x-guest-token': token,
    'User-Agent': USER_AGENT,
    'Content-Type': 'application/json',
  };

  let res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });

  // 404 = stale query ID → refresh from X's JS bundle once and retry
  if (res.status === 404 && !queryIdRefreshExhausted) {
    logger.warn('Twitter GraphQL 404, refreshing query IDs', { operationName, queryId });
    queryIdsRefreshed = false;
    await refreshQueryIds();
    const newQueryId = getQueryId(operationName);
    if (newQueryId !== queryId) {
      url = `https://x.com/i/api/graphql/${newQueryId}/${operationName}?${params}`;
      await rateLimit();
      res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
    }
  }

  // 403 or 429 = guest token expired or rate-limited → rotate guest token and retry once
  if (res.status === 403 || res.status === 429) {
    logger.warn('Twitter guest token expired or rate-limited, rotating', { status: res.status });
    guestToken = null;
    const newToken = await activateGuestToken();
    await rateLimit();
    res = await fetch(url, {
      headers: { ...headers, 'x-guest-token': newToken },
      signal: AbortSignal.timeout(15_000),
    });
  }

  if (!res.ok) {
    throw new Error(`GraphQL ${operationName} failed: ${res.status} ${res.statusText}`);
  }
  return res.json();
}

// ── Tweet parsing ──

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseTweetEntry(entry: any): ParsedTweet | null {
  try {
    const content = entry?.content;
    const itemContent = content?.itemContent ?? content?.content;
    const tweetResults = itemContent?.tweet_results ?? itemContent?.tweetResult;
    const result = tweetResults?.result;

    if (!result || result.__typename === 'TweetTombstone') return null;

    const tweet =
      result.__typename === 'TweetWithVisibilityResults' ? result.tweet : result;

    if (!tweet?.legacy) return null;
    // Skip retweets and pinned entries
    if (tweet.legacy.retweeted_status_result) return null;
    if (typeof entry?.entryId === 'string' && entry.entryId.startsWith('pinned-')) return null;

    const legacy = tweet.legacy;
    const text: string = legacy.full_text;
    const createdAt: string = legacy.created_at;
    const tweetId: string = legacy.id_str || tweet.rest_id || '';

    // Extract video URL (prefer ~720p MP4 <= 1.5Mbps for fast mobile proxy playback, skip animated_gif)
    let videoUrl: string | undefined;
    let thumbnailUrl: string | undefined;
    let durationSeconds: number | undefined;
    let playback: ParsedTweet["playback"];
    const media = legacy.extended_entities?.media;
    if (media) {
      for (const m of media) {
        if (m.type === 'video') {
          if (m.ext_media_availability?.status === 'Unavailable') continue;
          thumbnailUrl = m.media_url_https;
          if (typeof m.video_info?.duration_millis === 'number' && m.video_info.duration_millis > 0) {
            durationSeconds = Math.round(m.video_info.duration_millis / 1000);
          }
          const mp4Variants = (m.video_info?.variants || [])
            .filter(
              (v: { content_type: string; bitrate?: number }) =>
                v.content_type === 'video/mp4' && v.bitrate != null,
            )
            .sort(
              (a: { bitrate?: number }, b: { bitrate?: number }) =>
                (b.bitrate || 0) - (a.bitrate || 0),
            );
          if (mp4Variants.length > 0) {
            const preferred = mp4Variants.find((v: { bitrate?: number }) => (v.bitrate || 0) <= 1_500_000);
            videoUrl = (preferred ?? mp4Variants[mp4Variants.length - 1]).url;
            playback = { low: mp4Variants[mp4Variants.length - 1].url, high: mp4Variants[0].url };
            break;
          }
        } else if (!thumbnailUrl && m.type === 'photo') {
          thumbnailUrl = m.media_url_https;
        }
      }
    }

    const hashtags: string[] = (legacy.entities?.hashtags || []).map(
      (h: { text: string }) => h.text,
    );
    const mentions: string[] = (legacy.entities?.user_mentions || []).map(
      (m: { screen_name: string }) => m.screen_name,
    );
    const urls: string[] = (legacy.entities?.urls || []).map(
      (u: { expanded_url: string }) => u.expanded_url,
    );

    return { text, createdAt, tweetId, videoUrl, thumbnailUrl, durationSeconds, playback, hashtags, mentions, urls };
  } catch {
    return null;
  }
}

// ── User ID resolution ──

const userIdCache = new Map<string, string>();

async function getUserId(handle: string): Promise<string> {
  const cached = userIdCache.get(handle.toLowerCase());
  if (cached) return cached;

  const data = await graphqlFetch(
    'UserByScreenName',
    { screen_name: handle, withSafetyModeUserFields: true },
    STANDARD_FEATURES,
  );

  const restId = data?.data?.user?.result?.rest_id;
  if (!restId) {
    throw new Error(`Could not resolve user ID for @${handle}`);
  }

  userIdCache.set(handle.toLowerCase(), restId);
  return restId;
}

// ── Timeline fetchers ──

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractEntries(data: any, path: string[]): any[] {
  let node = data?.data;
  for (const key of path) {
    node = node?.[key];
  }
  const timelineObj = node?.timeline_v2 ?? node?.timeline;
  const timeline = timelineObj?.timeline;
  const instructions = timeline?.instructions || [];
  const entries: unknown[] = [];
  for (const inst of instructions) {
    if (inst.entries) entries.push(...inst.entries);
  }
  return entries;
}

export async function getUserTweets(userId: string, count = 40): Promise<ParsedTweet[]> {
  return (await timelinePage(userId, count)).tweets;
}

export async function timelinePage(userId: string, count = 40, cursor?: string) {
  const data = await graphqlFetch(
    'UserTweets',
    {
      userId,
      count, cursor,
      includePromotedContent: false,
      withQuickPromoteEligibilityTweetFields: true,
      withVoice: true,
      withV2Timeline: true,
    },
    STANDARD_FEATURES,
  );

  const entries = extractEntries(data, ['user', 'result']);
  return {
    tweets: entries.map(parseTweetEntry).filter((t): t is ParsedTweet => t !== null),
    next: entries.find(entry => entry.content?.cursorType === 'Bottom')?.content?.value as string | undefined,
  };
}

export async function getUserHighlightsTweets(
  userId: string,
  count = 20,
): Promise<ParsedTweet[]> {
  try {
    const data = await graphqlFetch(
      'UserHighlightsTweets',
      {
        userId,
        count,
        includePromotedContent: false,
        withVoice: true,
      },
      STANDARD_FEATURES,
    );

    const entries = extractEntries(data, ['user', 'result']);
    return entries.map(parseTweetEntry).filter((t): t is ParsedTweet => t !== null);
  } catch (err) {
    logger.warn('Twitter UserHighlightsTweets failed', {
      userId,
      error_message: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
}

export async function getTweetReplies(
  tweetId: string,
  count = 10,
): Promise<ParsedTweet[]> {
  if (tweetDetailDisabled) return [];
  try {
    const data = await graphqlFetch(
      'TweetDetail',
      {
        focalTweetId: tweetId,
        with_rux_injections: false,
        rankingMode: 'Relevance',
        includePromotedContent: false,
        withCommunity: true,
        withQuickPromoteEligibilityTweetFields: true,
        withBirdwatchNotes: true,
        withVoice: true,
        withV2Timeline: true,
      },
      SEARCH_FEATURES,
      { withArticlePlainText: false },
    );

    // TweetDetail returns threaded conversation entries
    const instructions =
      data?.data?.threaded_conversation_with_injections_v2?.instructions || [];
    const entries: unknown[] = [];
    for (const inst of instructions) {
      if (inst.entries) entries.push(...inst.entries);
    }

    // Filter to conversation entries (replies), skip the focal tweet itself
    const replies: ParsedTweet[] = [];
    for (const entry of entries) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const e = entry as any;
      // Reply threads come as "conversationthread-" entries with items array
      if (e.entryId?.startsWith('conversationthread-')) {
        const items = e.content?.items || [];
        for (const item of items) {
          const parsed = parseTweetEntry({ content: item.item });
          if (parsed) replies.push(parsed);
        }
      }
      // Single replies come as "tweet-" entries (skip the focal tweet)
      if (e.entryId?.startsWith('tweet-') && !e.entryId?.includes(tweetId)) {
        const parsed = parseTweetEntry(e);
        if (parsed) replies.push(parsed);
      }
      if (replies.length >= count) break;
    }

    return replies.slice(0, count);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('404')) {
      tweetDetailDisabled = true;
      logger.warn('Twitter TweetDetail 404 — disabling reply enrichment for this run', {
        tweetId,
        error_message: msg,
      });
    } else {
      logger.warn('Twitter TweetDetail failed', {
        tweetId,
        error_message: msg,
      });
    }
    return [];
  }
}

export async function searchTweets(
  query: string,
  product: 'Videos' | 'Latest' | 'Top' = 'Videos',
  count = 20,
): Promise<ParsedTweet[]> {
  const data = await graphqlFetch(
    'SearchTimeline',
    { rawQuery: query, count, querySource: 'typed_query', product },
    SEARCH_FEATURES,
    { withArticleRichContentState: false },
  );

  const searchResult =
    data?.data?.search_by_raw_query?.search_timeline?.timeline;
  const instructions = searchResult?.instructions || [];
  const entries: unknown[] = [];
  for (const inst of instructions) {
    if (inst.entries) entries.push(...inst.entries);
  }
  return entries.map(parseTweetEntry).filter((t): t is ParsedTweet => t !== null);
}

export async function resolveUserId(handle: string): Promise<string> {
  return getUserId(handle);
}
