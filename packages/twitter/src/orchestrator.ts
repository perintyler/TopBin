/**
 * Twitter highlight extraction orchestrator.
 *
 * Wires together the extraction pipeline:
 * 1. Fetch — pull timeline + highlighted tweets per account
 * 2. Dedup — merge sources, filter to recent videos
 * 3. Extract — deterministic regex extraction from tweet text
 * 4. Enrich — fetch replies for unresolved tweets, re-run extraction
 * 5. LLM — batch remaining unknowns to Claude Haiku
 * 6. Build — assemble TwitterHighlight objects
 */

import type { TwitterHighlight, TwitterConfig, TimeWindow } from './types';
import { resolveUserId, timelinePage, ensureQueryIds, resetTwitterRunState } from './api-client';
import { filterVideoTweets } from './dedup';
import { extractMatchFromTweet } from './extraction';
import { enrichFromReplies, type TweetWithMatch } from './enrichment';
import { extractMatchesFromTweetsBatch } from './llm';
import { buildHighlight } from './highlight-builder';
import { isHighlightTweet } from './content-filter';
import { HANDLE_TO_TEAM } from './data/handles';
import { logger } from '@topbin/observability';

export async function fetchTwitterApiHighlights(
  config: TwitterConfig,
  window?: TimeWindow,
): Promise<TwitterHighlight[]> {
  resetTwitterRunState();
  const enabledAccounts = config.accounts.filter(a => a.enabled).map(a => a.handle);
  const accountsPerRun = config.accounts_per_run;

  // Advance by accountsPerRun each hour so 100% of enabled accounts are covered in round-robin
  const hourSlot = Math.floor(Date.now() / (60 * 60 * 1000));
  const offset = enabledAccounts.length > 0 ? (hourSlot * accountsPerRun) % enabledAccounts.length : 0;
  const accounts: string[] = [];
  for (let i = 0; i < Math.min(accountsPerRun, enabledAccounts.length); i++) {
    accounts.push(enabledAccounts[(offset + i) % enabledAccounts.length]);
  }

  const since = window?.from ?? new Date(Date.now() - 24 * 60 * 60 * 1000);

  // Proactively fetch fresh query IDs to avoid 404 → refresh → retry on every call
  await ensureQueryIds();

  logger.info('Twitter extraction starting', {
    accountCount: accounts.length,
    since: since.toISOString(),
    accounts: accounts.join(', '),
  });

  const highlights: TwitterHighlight[] = [];
  const seenIds = new Set<string>();

  // Matchday commentary can bury the video beyond page one. Bound backfill
  // across the run so a busy account cannot consume the whole workflow step.
  let pageBudget = 24;
  const deadline = Date.now() + 235_000;
  for (const account of accounts) {
    if (Date.now() >= deadline) {
      await logger.warn('plays:timeline-budget', { account });
      break;
    }
    try {
      const userId = await resolveUserId(account);

      // 1. Fetch (timeline only — highlights tab rarely has unique content and costs an extra API call)
      const first = await timelinePage(userId);
      const timelineTweets = [...first.tweets];
      let page = first;
      const clubFeed = HANDLE_TO_TEAM[account.toLowerCase()] || account === 'SkyBetChamp';
      for (let depth = 1; clubFeed && depth < 4 && pageBudget > 0 && page.next && Date.now() < deadline; depth++) {
        if (!page.tweets.length || page.tweets.some(t => Date.parse(t.createdAt) < since.getTime())) break;
        pageBudget--;
        try {
          const next = await timelinePage(userId, 40, page.next);
          timelineTweets.push(...next.tweets);
          if (next.next === page.next) break;
          page = next;
        } catch { break; } // Retain valid earlier pages during transient failures.
      }

      // 2. Dedup & filter
      const videoTweets = filterVideoTweets(timelineTweets, [], since, seenIds);

      // 2b. Content filter — reject non-match content (montages, promos, fan polls)
      const matchTweets = videoTweets.filter(tweet =>
        isHighlightTweet(tweet.text, !!tweet.videoUrl, account),
      );

      // 3. Extract (deterministic)
      const sourceAccountTeam = HANDLE_TO_TEAM[account.toLowerCase()] || undefined;
      const results: TweetWithMatch[] = matchTweets.map(tweet => ({
        tweet,
        match: extractMatchFromTweet({
          text: tweet.text,
          hashtags: tweet.hashtags,
          mentions: tweet.mentions,
          account,
          sourceAccountTeam,
        }),
      }));

      // 4. Enrich (replies)
      if (!sourceAccountTeam) await enrichFromReplies(results, account);

      // 5. LLM fallback
      const needsLlm = results
        .map((r, i) => ({ tweet: r.tweet, index: i }))
        .filter(({ index }) => !sourceAccountTeam && results[index].match.home === 'Unknown');

      if (needsLlm.length > 0) {
        try {
          const llmResults = await extractMatchesFromTweetsBatch(
            needsLlm.map(({ tweet }) => ({
              text: tweet.text,
              hashtags: tweet.hashtags,
              mentions: tweet.mentions,
              account,
            })),
          );
          for (let i = 0; i < llmResults.length; i++) {
            if (llmResults[i].home !== 'Unknown') {
              results[needsLlm[i].index].match = llmResults[i];
            }
          }
        } catch (err) {
          logger.warn(`Twitter LLM extraction failed for @${account}`, {
            error_message: err instanceof Error ? err.message : String(err),
          });
        }
      }

      // 6. Build highlights
      for (const { tweet, match } of results) {
        highlights.push(buildHighlight(tweet, match, account));
      }

      const filtered = videoTweets.length - matchTweets.length;
      logger.info('Twitter account fetched', {
        account,
        team: sourceAccountTeam,
        timeline: timelineTweets.length,
        videos: videoTweets.length,
        filtered,
        matches: matchTweets.length,
        llm: needsLlm.length,
        highlights: results.length,
      });
    } catch (err) {
      logger.error(`Twitter account failed: @${account}`, err);
    }
  }

  logger.info('Twitter extraction complete', {
    total: highlights.length, extraPages: 24 - pageBudget,
  });

  return highlights;
}
