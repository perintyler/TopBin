/**
 * Twitter Playwright scraper — browser-based fallback for when the API is unavailable.
 *
 * Launches headless Chromium, scrolls through account timelines, and extracts
 * tweets with video content. Uses the same extraction pipeline as the API client.
 */

import type { Browser, Page } from 'playwright';
import type { TweetMatchResult, TwitterHighlight, TimeWindow, TwitterConfig } from './types';
import { extractMatchFromTweet } from './extraction';
import { extractMatchesFromTweetsBatch } from './llm';
import { extractTitle } from './highlight-builder';
import { isHighlightTweet } from './content-filter';

// ── Types ──

interface ScrapedTweet {
  account: string;
  text: string;
  tweetUrl: string;
  timestamp: string;
  hasVideo: boolean;
  hasImage: boolean;
  imageUrl?: string;
  videoDurationSeconds?: number;
}

// ── Constants ──

const MAX_TWEETS_PER_ACCOUNT = 200;
const MAX_SCROLL_ITERATIONS = 30;

// ── Browser management ──

let browser: Browser | null = null;

export async function getBrowser(): Promise<Browser> {
  if (browser?.isConnected()) return browser;
  const { chromium } = await import('playwright');
  browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  return browser;
}

export async function closeBrowser(): Promise<void> {
  if (browser) {
    await browser.close().catch(() => {});
    browser = null;
  }
}

// ── Tweet scraping ──

async function scrapeTweets(
  page: Page,
  account: string,
  since?: Date,
): Promise<ScrapedTweet[]> {
  const tweets: ScrapedTweet[] = [];
  const seenUrls = new Set<string>();
  let reachedCutoff = false;

  try {
    await page.goto(`https://x.com/${account}`, {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    });
    await page.locator('article').first().waitFor({ timeout: 12000 });
    await page.waitForTimeout(1500);

    for (let scroll = 0; scroll <= MAX_SCROLL_ITERATIONS; scroll++) {
      const articles = await page.locator('article').all();
      let newTweetsThisScroll = 0;

      for (const article of articles) {
        if (tweets.length >= MAX_TWEETS_PER_ACCOUNT) break;

        try {
          const timeLink = article.locator('a:has(time)').first();
          const href = await timeLink
            .getAttribute('href', { timeout: 2000 })
            .catch(() => null);
          const tweetUrl = href ? `https://x.com${href}` : '';

          if (tweetUrl && seenUrls.has(tweetUrl)) continue;
          if (tweetUrl) seenUrls.add(tweetUrl);

          const time = article.locator('time').first();
          const datetime = await time
            .getAttribute('datetime', { timeout: 2000 })
            .catch(() => null);
          const timestamp = datetime || new Date().toISOString();

          if (since && datetime) {
            const tweetDate = new Date(datetime);
            if (tweetDate < since) {
              reachedCutoff = true;
              break;
            }
          }

          const text = await article.innerText({ timeout: 3000 });

          const hasVideo =
            (await article
              .locator('[data-testid="videoPlayer"], [data-testid="tweetPhoto"] video')
              .count()) > 0 || text.toLowerCase().includes('video');

          let videoDurationSeconds: number | undefined;
          if (hasVideo) {
            videoDurationSeconds = await article
              .locator('video')
              .first()
              .evaluate(
                (el: HTMLVideoElement) =>
                  el.duration && isFinite(el.duration)
                    ? Math.round(el.duration)
                    : undefined,
              )
              .catch(() => undefined);
          }

          const hasImage =
            (await article.locator('img[src*="pbs.twimg.com/media"]').count()) > 0;

          let imageUrl: string | undefined;
          if (hasImage) {
            imageUrl =
              (await article
                .locator('img[src*="pbs.twimg.com/media"]')
                .first()
                .getAttribute('src', { timeout: 2000 })
                .catch(() => undefined)) || undefined;
          }

          const firstLine = text.split('\n')[0]?.trim() || '';
          if (firstLine === 'Pinned') continue;

          tweets.push({
            account,
            text,
            tweetUrl,
            timestamp,
            hasVideo,
            hasImage,
            imageUrl,
            videoDurationSeconds,
          });
          newTweetsThisScroll++;
        } catch {
          continue;
        }
      }

      if (reachedCutoff || tweets.length >= MAX_TWEETS_PER_ACCOUNT) break;
      if (!since && scroll >= 5) break;
      if (newTweetsThisScroll === 0 && scroll > 0) break;

      await page.evaluate(() => window.scrollBy(0, window.innerHeight * 3));
      await page.waitForTimeout(2000);
    }
  } catch (err) {
    console.error(
      `[twitter] Failed to scrape @${account}:`,
      err instanceof Error ? err.message : err,
    );
  }

  return tweets;
}

// ── Main entry point ──

export async function fetchTwitterHighlights(
  config: TwitterConfig,
  window?: TimeWindow,
): Promise<TwitterHighlight[]> {
  const enabledAccounts = config.accounts.filter(a => a.enabled).map(a => a.handle);
  const accounts = enabledAccounts.slice(0, config.accounts_per_run);
  const since = window?.from ?? new Date(Date.now() - 24 * 60 * 60 * 1000);

  console.log(
    `[twitter] Scraping ${accounts.length} accounts since ${since.toISOString()}: ${accounts.join(', ')}`,
  );

  let b: Browser;
  try {
    b = await getBrowser();
  } catch (err) {
    console.error(
      '[twitter] Failed to launch browser:',
      err instanceof Error ? err.message : err,
    );
    return [];
  }

  const context = await b.newContext({
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  const highlights: TwitterHighlight[] = [];

  try {
    for (const account of accounts) {
      const tweets = await scrapeTweets(page, account, since);
      const highlightTweets = tweets.filter(t =>
        isHighlightTweet(t.text, t.hasVideo, account),
      );

      // Step 1: Deterministic extraction
      const needsLlm: Array<{ tweet: ScrapedTweet; index: number }> = [];
      const results: Array<{ tweet: ScrapedTweet; match: TweetMatchResult }> = [];

      for (const tweet of highlightTweets) {
        const hashtags = (tweet.text.match(/#(\w+)/g) || []).map(h => h.slice(1));
        const mentions = (tweet.text.match(/@(\w+)/g) || []).map(m => m.slice(1));

        const match = extractMatchFromTweet({
          text: tweet.text,
          hashtags,
          mentions,
          account,
        });
        results.push({ tweet, match });
        if (match.home === 'Unknown') {
          needsLlm.push({ tweet, index: results.length - 1 });
        }
      }

      // Step 2: Batch LLM fallback
      if (needsLlm.length > 0) {
        try {
          const llmResults = await extractMatchesFromTweetsBatch(
            needsLlm.map(({ tweet }) => ({
              text: tweet.text,
              hashtags: (tweet.text.match(/#(\w+)/g) || []).map(h => h.slice(1)),
              mentions: (tweet.text.match(/@(\w+)/g) || []).map(m => m.slice(1)),
              account,
            })),
          );
          for (let i = 0; i < llmResults.length; i++) {
            if (llmResults[i].home !== 'Unknown') {
              results[needsLlm[i].index].match = llmResults[i];
            }
          }
        } catch (err) {
          console.warn(
            `[twitter] LLM extraction failed for @${account}:`,
            err instanceof Error ? err.message : err,
          );
        }
      }

      // Build highlights
      for (const { tweet, match } of results) {
        const id = tweet.tweetUrl
          ? `twitter-${tweet.tweetUrl.split('/').pop()}`
          : `twitter-${account}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

        highlights.push({
          id,
          title: extractTitle(tweet.text, tweet.account),
          homeTeam: match.home,
          awayTeam: match.away,
          homeScore: match.homeScore,
          awayScore: match.awayScore,
          league: match.league,
          videoUrl: tweet.tweetUrl,
          thumbnailUrl: tweet.imageUrl,
          publishedAt: tweet.timestamp,
          source: 'twitter',
          sourceAccount: account,
          durationSeconds: tweet.videoDurationSeconds,
        });
      }

      const llmCount = needsLlm.length > 0 ? `, ${needsLlm.length} sent to LLM` : '';
      console.log(
        `[twitter] @${account}: ${tweets.length} tweets, ${highlightTweets.length} highlights${llmCount}`,
      );
    }
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }

  console.log(
    `[twitter] Total: ${highlights.length} highlights from ${accounts.length} accounts`,
  );
  return highlights;
}
