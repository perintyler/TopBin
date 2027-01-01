import { Hono } from 'hono';
import type { Env } from '../env';
import { HighlightQueue, toCamel, attachMatch, fetchMatchStats } from '@topbin/highlight-queue';
import { logger } from '@topbin/observability';

const feed = new Hono<{ Bindings: Env; Variables: { authedUserId: number | null } }>();

async function fetchHighlightBySlug(db: D1Database, matchSlug: string, authedUserId: number | null) {
  const enrichedQuery = `
    SELECT h.*, m.utc_date as match_date, m.events, m.competition, m.competition_code, m.matchday, m.status as match_status,
      s.narrative as story_narrative, s.key_moments as story_key_moments, s.player_highlights as story_player_highlights,
      COALESCE(ui.watched, 0) as watched, COALESCE(ui.liked, 0) as liked, COALESCE(ui.disliked, 0) as disliked
    FROM highlights h
    INNER JOIN matches m ON h.match_key = m.match_key
    INNER JOIN stories s ON m.match_key = s.match_key
    LEFT JOIN user_interactions ui ON ui.highlight_id = h.id AND ui.user_id = ?
    WHERE (h.uuid = ? OR h.match_slug = ?) AND h.video_dead = 0`;
  let row = await db.prepare(enrichedQuery).bind(authedUserId ?? 0, matchSlug, matchSlug).first();

  if (!row) {
    const bareQuery = `
      SELECT h.*, m.utc_date as match_date, m.events, m.competition, m.competition_code, m.matchday, m.status as match_status,
        s.narrative as story_narrative, s.key_moments as story_key_moments, s.player_highlights as story_player_highlights,
        COALESCE(ui.watched, 0) as watched, COALESCE(ui.liked, 0) as liked, COALESCE(ui.disliked, 0) as disliked
      FROM highlights h
      LEFT JOIN matches m ON h.match_key = m.match_key
      LEFT JOIN stories s ON m.match_key = s.match_key
      LEFT JOIN user_interactions ui ON ui.highlight_id = h.id AND ui.user_id = ?
      WHERE (h.uuid = ? OR h.match_slug = ?) AND h.video_dead = 0`;
    row = await db.prepare(bareQuery).bind(authedUserId ?? 0, matchSlug, matchSlug).first();
  }

  if (!row) return null;
  const h = toCamel(row);
  delete h.rawJson;
  const stats = h.matchKey ? await fetchMatchStats(db, h.matchKey as string) : null;
  attachMatch(h, stats);

  if (h.storyNarrative) {
    h.story = {
      narrative: h.storyNarrative,
      keyMoments: h.storyKeyMoments ? JSON.parse(h.storyKeyMoments as string) : [],
      playerHighlights: h.storyPlayerHighlights ? JSON.parse(h.storyPlayerHighlights as string) : []
    };
    delete h.storyNarrative;
    delete h.storyKeyMoments;
    delete h.storyPlayerHighlights;
  }

  return h;
}

// GET /batch — returns a batch of unwatched highlights
feed.get('/batch', async (c) => {
  const authedUserId = c.get('authedUserId');
  if (!c.env.DB) return c.json({ error: 'Unavailable' }, 503);
  if (!authedUserId && c.req.query('format') === 'recaps') return c.json({ error: 'Unauthorized' }, 401);

  // Fresh mode: developers can preview the feed as a new user (no interactions)
  let fresh = false;
  if (authedUserId && c.req.query('fresh') === '1') {
    const user = await c.env.DB.prepare('SELECT developer FROM users WHERE id = ?').bind(authedUserId).first<{ developer: number }>();
    fresh = !!user?.developer;
  }

  // A cached random batch can repeat the whole previous page during prefetch.
  const user = authedUserId ? await c.env.DB.prepare('SELECT leagues FROM users WHERE id = ?').bind(authedUserId).first<{ leagues: string | null }>() : null;
  const leagues = user?.leagues?.split(',').filter(Boolean) ?? [];
  const queue = new HighlightQueue(c.env.DB, authedUserId ?? 0, !authedUserId || fresh, c.req.query('widen') === '1' ? [] : leagues, c.req.raw.cf?.country as string | undefined);
  const exclude = (c.req.query('exclude') ?? '').split(',').filter(id => id && id.length <= 100).slice(-300);
  const signals = new Map<string, number>();
  try {
    const pairs = JSON.parse((c.req.query('taste') || '[]').slice(0, 3000));
    if (Array.isArray(pairs)) for (const pair of pairs.slice(0, 48)) {
      if (Array.isArray(pair) && typeof pair[0] === 'string' && pair[0].length <= 80 && Number.isFinite(pair[1])) signals.set(pair[0], pair[1]);
    }
  } catch { /* Ignore invalid client hints. */ }
  const result = c.req.query('format') === 'recaps' ? await queue.pop() : await queue.popPlays(exclude, signals, c.req.query('replay') === '1');
  const clips = result?.highlights ?? [];
  const log = logger.info('feed:batch', {
    bucket: result?.bucket ?? 'empty',
    count: clips.length,
    withStory: clips.filter(h => h.story).length,
    within72h: clips.filter(h => Date.parse(String(h.matchDate)) >= Date.now() - 72 * 3600000).length,
    sources: [...new Set(clips.map(h => h.source))].join(','),
  });
  if (log) c.executionCtx.waitUntil(log);
  c.header('Cache-Control', 'private, no-store');
  c.header('x-cache', fresh ? 'FRESH' : 'BYPASS');
  return c.json({ ...(result ?? { highlights: [] }), guest: !authedUserId });
});

// GET /next — legacy single-highlight endpoint
feed.get('/next', async (c) => {
  const authedUserId = c.get('authedUserId');
  if (!authedUserId || !c.env.DB) return c.json({ error: 'Unauthorized' }, 401);

  const queue = new HighlightQueue(c.env.DB, authedUserId, false, [], c.req.raw.cf?.country as string | undefined);
  const result = await queue.popPlays();
  return c.json({ highlight: result?.highlights[0] ?? null, bucket: result?.bucket });
});

// GET /by-slug/:slug — fetch a specific highlight by match slug (deep links)
feed.get('/by-slug/:slug', async (c) => {
  const authedUserId = c.get('authedUserId');
  if (!c.env.DB) return c.json({ error: 'Database not configured' }, 500);

  const matchSlug = c.req.param('slug');
  if (!matchSlug) return c.json({ error: 'Missing slug' }, 400);
  const highlight = await fetchHighlightBySlug(c.env.DB, matchSlug, authedUserId);
  if (!highlight || (!authedUserId && highlight.contentType !== 'play')) return c.json({ error: 'Not found' }, 404);
  return c.json({ highlight });
});

// GET /share/:slug — public read-only shared highlight endpoint
feed.get('/share/:slug', async (c) => {
  if (!c.env.DB) return c.json({ error: 'Database not configured' }, 500);

  const matchSlug = c.req.param('slug');
  if (!matchSlug) return c.json({ error: 'Missing slug' }, 400);
  const highlight = await fetchHighlightBySlug(c.env.DB, matchSlug, null);
  if (!highlight) return c.json({ error: 'Not found' }, 404);
  return c.json({ highlight });
});

export default feed;
