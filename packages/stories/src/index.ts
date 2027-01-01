import type { StoryJob, MatchData, MatchStat, StoryResult, GenerateStoryOpts, LegacyGenerateStoryOpts } from './types';
import { STORY_SYSTEM_PROMPT } from './prompt';
import { buildContext, searchNews } from './context';
import { extractKeyMoments, extractPlayerHighlights } from './events';
import { logger } from '@topbin/observability';

export class StoryAuthError extends Error {}

export type { StoryJob, StoryResult, GenerateStoryOpts, LegacyGenerateStoryOpts, MatchData, MatchStat } from './types';
export { STORY_SYSTEM_PROMPT } from './prompt';
export { buildContext, searchNews } from './context';
export { extractKeyMoments, extractPlayerHighlights } from './events';

/**
 * Generate a story for a match using pre-fetched data.
 * Does NOT save to D1 — the caller is responsible for persistence.
 */
export async function generateStory(opts: GenerateStoryOpts): Promise<StoryResult>;
/**
 * @deprecated Use the overload that accepts pre-fetched matchData/matchStats instead.
 */
export async function generateStory(opts: LegacyGenerateStoryOpts): Promise<StoryResult>;
export async function generateStory(opts: GenerateStoryOpts | LegacyGenerateStoryOpts): Promise<StoryResult> {
  // Detect legacy usage (has `db` property)
  if ('db' in opts && opts.db) {
    return generateStoryLegacy(opts);
  }

  const { job, matchData, matchStats, anthropicApiKey, serperApiKey, model: modelOverride } = opts as GenerateStoryOpts;

  // Optionally fetch news
  let newsArticles: Array<{ title: string; snippet?: string }> = [];
  if (serperApiKey) {
    try {
      newsArticles = await searchNews(`${job.homeTeam} vs ${job.awayTeam}`, serperApiKey);
    } catch {
      // non-fatal
    }
  }

  const context = buildContext(job, matchData ?? null, matchStats, newsArticles);

  const model = modelOverride || 'claude-haiku-4-5-20251001';
  const maxRetries = 2;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      logger.info(`Calling Anthropic API for ${job.matchKey}, attempt ${attempt + 1}`);

      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': anthropicApiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: 1024,
          system: STORY_SYSTEM_PROMPT,
          messages: [{ role: 'user', content: context }],
        }),
      });

      if (!response.ok) {
        // Invalid credentials cannot recover during this job's retry loop.
        if (response.status === 401 || response.status === 403) {
          throw new StoryAuthError(`Anthropic API ${response.status}: check story credentials`);
        }
        const error = await response.text();
        if (response.status === 429 && attempt < maxRetries) {
          const retryAfter = parseInt(response.headers.get('retry-after') || '5', 10);
          logger.warn(`Rate limited, retrying after ${retryAfter}s`, { matchKey: job.matchKey, attempt });
          await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
          continue;
        }
        throw new Error(`Anthropic API ${response.status}: ${error}`);
      }

      const result = await response.json() as any;
      let narrative = '';
      for (const block of result.content) {
        if (block.type === 'text') narrative += block.text;
      }

      const keyMoments = extractKeyMoments(matchData ?? null);
      const playerHighlights = extractPlayerHighlights(matchData ?? null);

      return {
        matchKey: job.matchKey,
        narrative: narrative.trim(),
        keyMoments,
        playerHighlights,
        tokensInput: result.usage.input_tokens,
        tokensOutput: result.usage.output_tokens,
        model,
      };

    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      // Don't retry on D1 constraint errors — these won't resolve with retries
      if (lastError.message.includes('UNIQUE constraint') || lastError.message.includes('SQLITE_CONSTRAINT')) {
        logger.warn(`Story already exists for ${job.matchKey}, aborting retries`);
        throw lastError;
      }
      logger.error('Story generation error', lastError.message, { matchKey: job.matchKey, attempt });
      if (lastError instanceof StoryAuthError) throw lastError;
      if (attempt < maxRetries) {
        const backoff = 2000 * Math.pow(2, attempt);
        await new Promise(resolve => setTimeout(resolve, backoff));
        continue;
      }
    }
  }

  throw lastError || new Error('Story generation failed after retries');
}

/**
 * Legacy path — fetches data from D1 and saves story.
 * @deprecated
 */
async function generateStoryLegacy(opts: LegacyGenerateStoryOpts): Promise<StoryResult> {
  const { job, db, anthropicApiKey, serperApiKey, model: modelOverride } = opts;

  const matchData = await db.prepare(
    'SELECT events FROM matches WHERE match_key = ?'
  ).bind(job.matchKey).first<MatchData>();

  const { results: statsRows } = await db.prepare(
    'SELECT stat_type, team, value_decimal, value_int, value_text FROM match_stats WHERE match_key = ?'
  ).bind(job.matchKey).all();
  const matchStats = (statsRows || []) as unknown as MatchStat[];

  const result = await generateStory({
    job,
    matchData: matchData ?? null,
    matchStats,
    anthropicApiKey,
    serperApiKey,
    model: modelOverride,
  });

  // Save to D1 (legacy behavior)
  await db.prepare(`
    INSERT OR IGNORE INTO stories (
      id, match_key, narrative, key_moments, player_highlights,
      news_articles, match_events, match_statistics, generated_at, model,
      tokens_input, tokens_output, highlight_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    job.matchKey,
    result.narrative,
    result.keyMoments ? JSON.stringify(result.keyMoments) : null,
    result.playerHighlights ? JSON.stringify(result.playerHighlights) : null,
    null,
    matchData?.events || null,
    matchStats.length > 0 ? JSON.stringify(matchStats) : null,
    result.model,
    result.tokensInput,
    result.tokensOutput,
    job.highlights.length,
  ).run();

  return result;
}
