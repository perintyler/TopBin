// Game Workflow — per-match lifecycle: stats → story
// Instance ID = match_key (one per game, triggered by DiscoveryWorkflow)

import { WorkflowEntrypoint, WorkflowStep, WorkflowEvent } from 'cloudflare:workers';
import { D1Storage } from '../storage/d1';
import { generateStory, StoryAuthError } from '@topbin/stories';
import type { StoryJob, MatchData, MatchStat } from '@topbin/stories';
import { logger } from '@topbin/observability';

interface Env {
  DB: D1Database;
  ESPN_STATS_WORKFLOW: Workflow;
  SOFASCORE_STATS_WORKFLOW: Workflow;
  FOTMOB_STATS_WORKFLOW: Workflow;
  CACHE?: KVNamespace;
  STORIES_ENABLED?: string;
  ANTHROPIC_API_KEY: string;
  ANTHROPIC_MODEL?: string;
  SERPER_API_KEY?: string;
  AXIOM_API_TOKEN?: string;
  ENVIRONMENT?: string;
}

interface GameParams {
  matchKey: string;
}

export class GameWorkflow extends WorkflowEntrypoint<Env, GameParams> {
  async run(event: WorkflowEvent<GameParams>, step: WorkflowStep) {
    const { matchKey } = event.payload;

    logger.configure(this.env);
    logger.resetTags();
    logger.setTags({ worker: 'etl', workflow: 'game', matchKey });

    const d1 = new D1Storage(this.env.DB);

    // Check match is finished
    const match = await step.do('check-match', async () => {
      const m = await d1.getMatch(matchKey);
      return m as any;
    }) as { home_team: string; away_team: string; utc_date: string; competition: string; competition_code: string; status: string; home_score: number | null; away_score: number | null } | null;

    if (!match || match.status !== 'FINISHED') {
      logger.info(`Match ${matchKey} not finished, skipping`);
      await logger.flush();
      return;
    }

    // Trigger stats workflows
    await step.do('trigger-stats', async () => {
      const hasStats = await d1.matchHasStats(matchKey);
      if (hasStats) {
        logger.info(`Match ${matchKey} already has stats`);
        return;
      }

      const statsParams = { matchKey, source: 'espn' as const };
      await Promise.allSettled([
        this.env.ESPN_STATS_WORKFLOW.create({ params: { ...statsParams, source: 'espn' } }),
        this.env.FOTMOB_STATS_WORKFLOW.create({ params: { ...statsParams, source: 'fotmob' } }),
        this.env.SOFASCORE_STATS_WORKFLOW.create({ params: { ...statsParams, source: 'sofascore' } }),
      ]);
      logger.info(`Stats workflows triggered for ${matchKey}`);
    });

    // Wait for stats — poll D1 with step.sleep between checks (max 20 attempts = ~10 min)
    const maxPolls = 20;
    for (let i = 0; i < maxPolls; i++) {
      const hasStats = await step.do(`check-stats-${i}`, () => d1.matchHasStats(matchKey));
      if (hasStats) break;
      if (i < maxPolls - 1) {
        await step.sleep(`wait-for-stats-${i}`, 30);
      } else {
        logger.warn(`Stats timeout for ${matchKey}, proceeding without`);
      }
    }

    // Highlights and stats stay available when optional text generation is paused.
    if (this.env.STORIES_ENABLED === 'false' || !this.env.ANTHROPIC_API_KEY ||
        await step.do('story-circuit', async () => !!(await this.env.CACHE?.get('story-auth-failed')))) {
      await step.do('record-stats-only', () => d1.trackWorkflowRun(event.instanceId, 'game', 'completed',
        undefined, { matchKey, story: 'paused' }));
      return;
    }

    // Check if story already exists
    const hasStory = await step.do('check-story', async () => {
      const { results } = await this.env.DB.prepare(
        'SELECT COUNT(*) as count FROM stories WHERE match_key = ?'
      ).bind(matchKey).all();
      return (results[0] as any)?.count > 0;
    });

    if (hasStory) {
      logger.info(`Story already exists for ${matchKey}`);
      await logger.flush();
      return;
    }

    // Fetch match data + stats + highlights for story generation (pre-fetched, no D1 in stories package)
    const storyInput = await step.do('fetch-story-data', async () => {
      const [matchDataResult, statsResult, highlightResult] = await Promise.all([
        this.env.DB.prepare('SELECT events FROM matches WHERE match_key = ?')
          .bind(matchKey).first<MatchData>(),
        this.env.DB.prepare(
          'SELECT stat_type, team, value_decimal, value_int, value_text FROM match_stats WHERE match_key = ?'
        ).bind(matchKey).all(),
        this.env.DB.prepare(`
          SELECT id, title, source, video_url
          FROM highlights
          WHERE match_key = ?
            AND home_team != 'Unknown' AND away_team != 'Unknown'
          ORDER BY published_at DESC
          LIMIT 10
        `).bind(matchKey).all(),
      ]);

      const matchData = matchDataResult ?? null;
      const matchStats = (statsResult.results || []) as unknown as MatchStat[];
      const highlights = (highlightResult.results || []).map((r: any) => ({
        id: r.id as string,
        title: r.title as string,
        source: r.source as string,
        url: r.video_url as string | undefined,
      }));

      const job: StoryJob = {
        matchKey,
        homeTeam: match.home_team,
        awayTeam: match.away_team,
        homeScore: match.home_score ?? undefined,
        awayScore: match.away_score ?? undefined,
        league: match.competition,
        matchDate: match.utc_date,
        highlights,
      };

      return { job, matchData, matchStats } as any;
    }) as { job: StoryJob; matchData: MatchData | null; matchStats: MatchStat[] };

    // Generate story (no D1 access inside)
    const storyResult = await step.do('generate-story', async () => {
      try {
        const result = await generateStory({
          job: storyInput.job,
          matchData: storyInput.matchData,
          matchStats: storyInput.matchStats,
          anthropicApiKey: this.env.ANTHROPIC_API_KEY,
          serperApiKey: this.env.SERPER_API_KEY,
          model: this.env.ANTHROPIC_MODEL,
        });
        logger.info(`Story generated for ${matchKey}`, {
          tokens: result.tokensInput + result.tokensOutput,
        });
        return result as any;
      } catch (err) {
        if (err instanceof StoryAuthError) {
          await this.env.CACHE?.put('story-auth-failed', '1', { expirationTtl: 3600 });
          await logger.warn('story:auth-paused', { matchKey });
          return null;
        }
        logger.error(`Story generation failed for ${matchKey}`, {
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    });

    if (!storyResult) {
      await step.do('record-auth-failure', () => d1.trackWorkflowRun(event.instanceId, 'game', 'failed',
        'Story credentials rejected', { matchKey }));
      return;
    }
    // Save story to D1 — uses INSERT OR IGNORE so retries/races don't error
    await step.do('save-story', async () => {
      // Re-check before insert (cached step results may be stale on workflow restart)
      const existing = await this.env.DB.prepare(
        'SELECT 1 FROM stories WHERE match_key = ? LIMIT 1'
      ).bind(matchKey).first();
      if (existing) {
        logger.info(`Story already saved for ${matchKey}, skipping insert`);
        return;
      }

      await this.env.DB.prepare(`
        INSERT OR IGNORE INTO stories (
          id, match_key, narrative, key_moments, player_highlights,
          news_articles, match_events, match_statistics, generated_at, model,
          tokens_input, tokens_output, highlight_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?, ?, ?)
      `).bind(
        crypto.randomUUID(),
        matchKey,
        storyResult.narrative,
        storyResult.keyMoments ? JSON.stringify(storyResult.keyMoments) : null,
        storyResult.playerHighlights ? JSON.stringify(storyResult.playerHighlights) : null,
        null,
        storyInput.matchData?.events || null,
        storyInput.matchStats.length > 0 ? JSON.stringify(storyInput.matchStats) : null,
        storyResult.model,
        storyResult.tokensInput,
        storyResult.tokensOutput,
        storyInput.job.highlights.length,
      ).run();
    });

    await step.do('track', async () => {
      await d1.trackWorkflowRun(event.instanceId, 'game', 'completed', undefined, { matchKey });
      await logger.flush();
    });
  }
}
