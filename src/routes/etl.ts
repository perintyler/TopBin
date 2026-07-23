import { Hono } from 'hono';
import type { Env } from '../env';
import { D1Storage } from '../../etl/storage/d1';
import { logger } from '@topbin/observability';

const STALENESS_THRESHOLD_HOURS = 6;

const etl = new Hono<{ Bindings: Env; Variables: { authedUserId: number | null } }>();

// GET /status — pipeline health overview with staleness detection
etl.get('/status', async (c) => {
  if (!c.env.DB) {
    return c.json({ error: 'Database not configured' }, 500);
  }

  const d1 = new D1Storage(c.env.DB);
  const workflows = await d1.getEtlStatus();

  const [matchCount, highlightCount, storyCount, coverageResult, freshnessResult] = await Promise.all([
    c.env.DB.prepare("SELECT COUNT(*) as cnt FROM matches WHERE utc_date >= datetime('now', '-7 days')").first<{ cnt: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) as cnt FROM highlights WHERE fetched_at >= datetime('now', '-24 hours')").first<{ cnt: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) as cnt FROM stories WHERE created_at >= datetime('now', '-7 days')").first<{ cnt: number }>(),
    c.env.DB.prepare(`
      SELECT
        COUNT(*) as total_finished,
        SUM(CASE WHEN ms.match_key IS NOT NULL THEN 1 ELSE 0 END) as with_stats,
        SUM(CASE WHEN s.match_key IS NOT NULL THEN 1 ELSE 0 END) as with_stories
      FROM matches m
      LEFT JOIN (SELECT DISTINCT match_key FROM match_stats) ms ON ms.match_key = m.match_key
      LEFT JOIN stories s ON s.match_key = m.match_key
      WHERE m.status = 'FINISHED' AND m.utc_date >= datetime('now', '-7 days')
    `).first<{ total_finished: number; with_stats: number; with_stories: number }>(),
    c.env.DB.prepare(`
      SELECT
        (SELECT MAX(published_at) FROM highlights) as newest_highlight,
        (SELECT MAX(utc_date) FROM matches WHERE status = 'FINISHED') as newest_match
    `).first<{ newest_highlight: string | null; newest_match: string | null }>(),
  ]);

  // Check staleness — no successful discovery run in STALENESS_THRESHOLD_HOURS
  const discoveryRun = workflows.find((w) => w.workflow_type === 'discovery');
  const highlightsRun = workflows.find((w) => w.workflow_type === 'highlights-collector');
  const youtubeRun = workflows.find((w) => w.workflow_type === 'youtube-rss');

  const now = Date.now();
  const thresholdMs = STALENESS_THRESHOLD_HOURS * 60 * 60 * 1000;

  const isStale = (run: typeof discoveryRun) => {
    if (!run?.last_completed || run.status !== 'completed') return true;
    return now - new Date(run.last_completed).getTime() > thresholdMs;
  };

  const stale = isStale(discoveryRun);

  if (stale) {
    logger.warn('etl:staleness_detected', {
      lastDiscovery: discoveryRun?.last_completed ?? 'never',
      thresholdHours: STALENESS_THRESHOLD_HOURS,
    });
  }

  const totalFinished = coverageResult?.total_finished ?? 0;
  const formatPct = (n: number) => totalFinished > 0 ? `${Math.round((n / totalFinished) * 100)}%` : '0%';

  const formatRelative = (dateStr: string | null | undefined) => {
    if (!dateStr) return 'never';
    const diffMs = now - new Date(dateStr).getTime();
    const hours = Math.floor(diffMs / (1000 * 60 * 60));
    if (hours < 1) return `${Math.floor(diffMs / (1000 * 60))}m ago`;
    if (hours < 48) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
  };

  const body = {
    stale,
    lastDiscovery: {
      timestamp: discoveryRun?.last_completed ?? null,
      status: discoveryRun?.status ?? 'unknown',
    },
    lastHighlightsCollector: {
      timestamp: highlightsRun?.last_completed ?? null,
      status: highlightsRun?.status ?? 'unknown',
    },
    lastYoutubeRSS: {
      timestamp: youtubeRun?.last_completed ?? null,
      status: youtubeRun?.status ?? 'unknown',
    },
    counts: {
      matchesLast7d: matchCount?.cnt ?? 0,
      highlightsLast24h: highlightCount?.cnt ?? 0,
      storiesLast7d: storyCount?.cnt ?? 0,
    },
    coverage: {
      matchesWithStats: formatPct(coverageResult?.with_stats ?? 0),
      matchesWithStories: formatPct(coverageResult?.with_stories ?? 0),
    },
    freshness: {
      newestHighlight: formatRelative(freshnessResult?.newest_highlight),
      newestMatch: formatRelative(freshnessResult?.newest_match),
    },
    workflows,
  };

  return c.json(body, stale ? 503 : 200);
});

// POST /trigger/highlights — trigger highlights collection with custom daysBack
etl.post('/trigger/highlights', async (c) => {
  if (!c.env.ETL_WORKER) {
    return c.json({ error: 'ETL worker not configured' }, 500);
  }

  const daysBack = c.req.query('daysBack') || '3';

  try {
    const resp = await c.env.ETL_WORKER.fetch(
      new Request(`https://etl-worker/trigger/highlights?daysBack=${daysBack}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${c.env.PIPELINE_RUNNER_TOKEN}` },
      })
    );
    const body = await resp.json() as Record<string, unknown>;
    return c.json(body, resp.status as any);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return c.json({ error: msg }, 500);
  }
});

// POST /trigger — forwards to ETL worker via service binding
etl.post('/trigger', async (c) => {
  const token = c.req.header('Authorization')?.replace('Bearer ', '');

  if (!c.env.PIPELINE_RUNNER_TOKEN) {
    return c.json({ error: 'Token not configured' }, 500);
  }
  if (!token || token !== c.env.PIPELINE_RUNNER_TOKEN) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  if (!c.env.ETL_WORKER) {
    logger.error('not_configured', { detail: 'ETL_WORKER service binding missing' });
    return c.json({ error: 'ETL worker not configured' }, 500);
  }

  const date = c.req.query('date') || new Date().toISOString().split('T')[0];

  try {
    const start = Date.now();
    const resp = await c.env.ETL_WORKER.fetch(
      new Request(`https://etl-worker/trigger?date=${date}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${c.env.PIPELINE_RUNNER_TOKEN}` },
      })
    );
    const latencyMs = Date.now() - start;
    logger.info('etl:trigger:service_binding', { latencyMs, status: resp.status });

    const body = await resp.json() as Record<string, unknown>;
    return c.json(body, resp.status as any);
  } catch (error) {
    logger.error('etl_trigger_failed', error, { endpoint: '/api/etl/trigger' });
    const msg = error instanceof Error ? error.message : String(error);
    return c.json({ error: msg }, 500);
  }
});

export default etl;
