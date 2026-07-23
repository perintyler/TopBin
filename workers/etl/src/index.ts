// ETL Worker entry point
// Hosts all 7 workflow classes, cron handlers, and queue consumers

import * as Sentry from '@sentry/cloudflare';
import { logger } from '@topbin/observability';
import { configureMetrics, trackEtlRun } from '../../../src/lib/metrics';
import { D1Storage } from '../../../etl/storage/d1';

// Cron imports
import { runYoutubeRSSCron } from '../../../src/cron/youtube-rss';
import { runDailyEmailCron } from '../../../src/cron/daily-email';
import { runDiscoveryCron } from '../../../src/cron/discovery';
import { runHighlightsCollectorCron } from '../../../src/cron/highlights-collector';

// Workflow exports (required by wrangler)
export { FBrefStatsWorkflow } from '../../../etl/workflows/stats/fbref-stats';
export { SofascoreStatsWorkflow } from '../../../etl/workflows/stats/sofascore-stats';
export { EspnStatsWorkflow } from '../../../etl/workflows/stats/espn-stats';
export { FotmobStatsWorkflow } from '../../../etl/workflows/stats/fotmob-stats';
export { DiscoveryWorkflow } from '../../../etl/workflows/discovery-workflow';
export { HighlightsCollectorWorkflow } from '../../../etl/workflows/highlights-collector-workflow';
export { GameWorkflow } from '../../../etl/workflows/game-workflow';

interface Env {
  DB: D1Database;
  ETL_RAW_DATA: R2Bucket;
  VIDEOS: R2Bucket;
  METRICS?: AnalyticsEngineDataset;
  MATCH_READY_QUEUE?: Queue;
  DISCOVERY_WORKFLOW?: Workflow;
  HIGHLIGHTS_COLLECTOR_WORKFLOW?: Workflow;
  GAME_WORKFLOW?: Workflow;
  HIGHLIGHT_CLEANER?: Fetcher;
  FOOTBALL_DATA_API_KEY?: string;
  YOUTUBE_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
  SERPER_API_KEY?: string;
  RESEND_API_KEY?: string;
  PIPELINE_RUNNER_TOKEN?: string;
  AXIOM_API_TOKEN?: string;
  ENVIRONMENT?: string;
  SENTRY_DSN?: string;
}

async function scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
  const cron = controller.cron;
  logger.configure(env);
  configureMetrics(env.METRICS);
  logger.resetTags();
  logger.setTags({ worker: 'etl', source: 'scheduled', cron });

  // Daily email runs at a specific time; everything else is the ETL pipeline
  if (cron === '0 14 * * *') {
    await runDailyEmailCron(env as any);
    await logger.flush();
    return;
  }

  // Default: run the ETL pipeline (discovery + highlights + youtube)
  const checkInId = Sentry.captureCheckIn({
    monitorSlug: 'footlama-etl-pipeline',
    status: 'in_progress',
  }, {
    schedule: { type: 'crontab', value: '0 * * * *' },
    checkinMargin: 5,
    maxRuntime: 2,
    timezone: 'UTC',
  });

  const withTimeout = <T>(fn: () => Promise<T>, name: string, ms = 45_000): Promise<T> =>
    Promise.race([
      fn(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`${name} timed out after ${ms}ms`)), ms)
      ),
    ]);

  const start = Date.now();
  const results = await Promise.allSettled([
    withTimeout(() => runDiscoveryCron(env as any), 'discovery'),
    withTimeout(() => runHighlightsCollectorCron(env as any), 'highlights-collector'),
    withTimeout(() => runYoutubeRSSCron(env as any), 'youtube-rss'),
  ]);

  const cronNames = ['discovery', 'highlights-collector', 'youtube-rss'];
  const allSucceeded = results.every((r) => r.status === 'fulfilled');
  results.forEach((result, i) => {
    const status = result.status === 'fulfilled' ? 'completed' : 'failed';
    trackEtlRun(cronNames[i], status, Date.now() - start, 0);
    if (result.status === 'fulfilled') {
      logger.info(`cron:${cronNames[i]}:success`);
    } else {
      Sentry.captureException(result.reason, { tags: { cron: cronNames[i] } });
      logger.error(`cron:${cronNames[i]}:failed`, { error: result.reason?.message ?? String(result.reason) });
    }
  });

  Sentry.captureCheckIn({
    checkInId,
    monitorSlug: 'footlama-etl-pipeline',
    status: allSucceeded ? 'ok' : 'error',
  });

  await logger.flush();
}

// Fetch handler — for service binding calls from API worker
async function handleFetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  logger.configure(env);
  configureMetrics(env.METRICS);
  logger.setTags({ worker: 'etl', source: 'fetch' });

  const url = new URL(request.url);

  // POST /trigger — create a discovery workflow
  if (url.pathname === '/trigger' && request.method === 'POST') {
    const token = request.headers.get('Authorization')?.replace('Bearer ', '');
    if (!env.PIPELINE_RUNNER_TOKEN || !token || token !== env.PIPELINE_RUNNER_TOKEN) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const date = url.searchParams.get('date') || new Date().toISOString().split('T')[0];
    if (!env.DISCOVERY_WORKFLOW) {
      return Response.json({ error: 'Discovery workflow not configured' }, { status: 500 });
    }

    const workflowId = `discovery-manual-${date}-${Date.now()}`;
    try {
      await env.DISCOVERY_WORKFLOW.create({ id: workflowId, params: { date } });
      logger.info('etl-worker:trigger:success', { workflowId });
      return Response.json({ ok: true, workflowId, params: { date } });
    } catch (error) {
      Sentry.captureException(error);
      logger.error('etl-worker:trigger:failed', error);
      const msg = error instanceof Error ? error.message : String(error);
      return Response.json({ error: msg }, { status: 500 });
    }
  }

  // POST /trigger/highlights — create a highlights-collector workflow
  if (url.pathname === '/trigger/highlights' && request.method === 'POST') {
    const token = request.headers.get('Authorization')?.replace('Bearer ', '');
    if (!env.PIPELINE_RUNNER_TOKEN || !token || token !== env.PIPELINE_RUNNER_TOKEN) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!env.HIGHLIGHTS_COLLECTOR_WORKFLOW) {
      return Response.json({ error: 'Highlights collector workflow not configured' }, { status: 500 });
    }

    const daysBack = parseInt(url.searchParams.get('daysBack') || '3', 10);
    const workflowId = `highlights-manual-${daysBack}d-${Date.now()}`;
    try {
      await env.HIGHLIGHTS_COLLECTOR_WORKFLOW.create({ id: workflowId, params: { daysBack } });
      logger.info('etl-worker:trigger-highlights:success', { workflowId, daysBack });
      return Response.json({ ok: true, workflowId, params: { daysBack } });
    } catch (error) {
      Sentry.captureException(error);
      logger.error('etl-worker:trigger-highlights:failed', error);
      const msg = error instanceof Error ? error.message : String(error);
      return Response.json({ error: msg }, { status: 500 });
    }
  }

  // GET /health
  if (url.pathname === '/health') {
    return Response.json({ ok: true, worker: 'footlama-etl' });
  }

  return Response.json({ error: 'Not found' }, { status: 404 });
}

// Queue consumer — receives match keys from discovery, creates GameWorkflows
async function handleQueue(batch: MessageBatch, env: Env, ctx: ExecutionContext): Promise<void> {
  logger.configure(env);
  configureMetrics(env.METRICS);
  logger.setTags({ worker: 'etl', source: 'queue', queue: batch.queue });

  // DLQ consumer — just log failed messages
  if (batch.queue === 'footlama-dlq') {
    for (const msg of batch.messages) {
      logger.error('dlq:message', { body: msg.body, id: msg.id });
      msg.ack();
    }
    await logger.flush();
    return;
  }

  // Main queue consumer — create GameWorkflows
  if (batch.queue === 'footlama-match-ready') {
    const runId = Date.now().toString(36);
    logger.info('queue:batch_received', { size: batch.messages.length });

    for (const msg of batch.messages) {
      const { matchKey, date } = msg.body as { matchKey: string; date: string };
      try {
        if (!env.GAME_WORKFLOW) throw new Error('GAME_WORKFLOW not configured');
        const safeId = `game-${matchKey.replace(/[^a-zA-Z0-9-]/g, '_')}-${runId}`;
        await env.GAME_WORKFLOW.create({
          id: safeId,
          params: { matchKey },
        });
        logger.info('queue:game_triggered', { matchKey });
        msg.ack();
      } catch (err) {
        Sentry.captureException(err, { tags: { matchKey } });
        logger.error('queue:game_trigger_failed', {
          matchKey,
          error: err instanceof Error ? err.message : String(err),
        });
        msg.retry();
      }
    }

    await logger.flush();
    return;
  }
}

export default Sentry.withSentry(
  (env: Env) => ({
    dsn: env.SENTRY_DSN,
    tracesSampleRate: 0,
  }),
  {
    fetch: handleFetch,
    scheduled,
    queue: handleQueue,
  } satisfies ExportedHandler<Env>,
);
