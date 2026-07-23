import type { Match, Highlight, CollectionResult } from './types';
import { RedditExtractor } from './extractors/reddit';
import { ScorebatExtractor } from './extractors/scorebat';
import { TwitterExtractor } from './extractors/twitter';
import { dedupInsertHighlights, populateHighlightLeagues } from './dedup';
import { logger } from '@topbin/observability';

export type { Match, Highlight, CollectionResult, ExtractorResult, HighlightExtractor } from './types';
export { RedditExtractor } from './extractors/reddit';
export { ScorebatExtractor } from './extractors/scorebat';
export { TwitterExtractor } from './extractors/twitter';
export { extractYouTubeRSSHighlights } from './extractors/youtube-rss';
export { extractYouTubeSearchHighlights } from './extractors/youtube-search';
export { dedupInsertHighlights, populateHighlightLeagues } from './dedup';

export interface CollectHighlightsOpts {
  db: D1Database;
  matches: Match[];
  importId: number;
  anthropicApiKey?: string;
  twitterBearerToken?: string;
}

/**
 * Collect highlights from all sources, dedup-insert into D1.
 */
export async function collectHighlights(opts: CollectHighlightsOpts): Promise<CollectionResult> {
  const { db, matches, importId, anthropicApiKey, twitterBearerToken } = opts;
  const sources: Record<string, number> = {};

  // Run all extractors in parallel with per-source timeouts
  const withTimeout = <T>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
    Promise.race([
      promise,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms)
      ),
    ]);

  const [redditResult, scorebatResult, twitterResult] = await Promise.all([
    withTimeout(new RedditExtractor().extract(matches), 30_000, 'Reddit').catch(err => {
      logger.error('[highlight-collector] Reddit failed', err);
      return { data: [] as Highlight[], raw: null, source: 'reddit', extractedAt: new Date().toISOString() };
    }),
    withTimeout(new ScorebatExtractor().extract(matches), 30_000, 'ScoreBat').catch(err => {
      logger.error('[highlight-collector] ScoreBat failed', err);
      return { data: [] as Highlight[], raw: null, source: 'scorebat', extractedAt: new Date().toISOString() };
    }),
    withTimeout(new TwitterExtractor(undefined, anthropicApiKey, twitterBearerToken).extract(matches), 90_000, 'Twitter').catch(err => {
      logger.error('[highlight-collector] Twitter failed', err);
      return { data: [] as Highlight[], raw: null, source: 'twitter', extractedAt: new Date().toISOString() };
    }),
  ]);

  const allHighlights = [
    ...redditResult.data,
    ...scorebatResult.data,
    ...twitterResult.data,
  ];

  sources.reddit = redditResult.data.length;
  sources.scorebat = scorebatResult.data.length;
  sources.twitter = twitterResult.data.length;

  // Dedup-insert
  const inserted = await dedupInsertHighlights(db, allHighlights, importId);

  // Backfill leagues
  const leaguesFilled = await populateHighlightLeagues(db);

  logger.info('[highlight-collector] Collection complete', {
    total: allHighlights.length,
    inserted,
    leaguesFilled,
    ...sources,
  });

  return {
    highlights: allHighlights,
    sources,
    extractedAt: new Date().toISOString(),
  };
}
