import { Hono } from 'hono';
import type { Env } from '../env';
import { HighlightQueue, toCamel, attachMatch, fetchMatchStats } from '@topbin/highlight-queue';
import { getOrSet } from '../lib/cache';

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
  if (!authedUserId || !c.env.DB) return c.json({ error: 'Unauthorized' }, 401);

  // Fresh mode: developers can preview the feed as a new user (no interactions)
  let fresh = false;
  if (c.req.query('fresh') === '1') {
    const user = await c.env.DB.prepare('SELECT developer FROM users WHERE id = ?').bind(authedUserId).first<{ developer: number }>();
    fresh = !!user?.developer;
  }

  const fetchFeed = async () => {
    const user = await c.env.DB!.prepare('SELECT leagues FROM users WHERE id = ?').bind(authedUserId).first<{ leagues: string | null }>();
    const leagues = user?.leagues ? user.leagues.split(',').filter(Boolean) : [];
    const queue = new HighlightQueue(c.env.DB!, authedUserId, fresh, leagues);
    return await queue.pop();
  };

  // Skip cache in fresh mode
  if (!fresh && c.env.CACHE) {
    const cacheKey = `feed:${authedUserId}`;
    const { data: result, hit } = await getOrSet(
      c.env.CACHE, cacheKey, 300, fetchFeed, c.executionCtx
    );
    c.header('x-cache', hit ? 'HIT' : 'MISS');
    if (!result) return c.json({ highlights: [] });
    return c.json(result);
  }

  const result = await fetchFeed();
  c.header('x-cache', fresh ? 'FRESH' : 'BYPASS');
  if (!result) return c.json({ highlights: [] });
  return c.json(result);
});

// GET /next — legacy single-highlight endpoint
feed.get('/next', async (c) => {
  const authedUserId = c.get('authedUserId');
  if (!authedUserId || !c.env.DB) return c.json({ error: 'Unauthorized' }, 401);

  const queue = new HighlightQueue(c.env.DB, authedUserId);
  return c.json(await queue.popOne());
});

// GET /by-slug/:slug — fetch a specific highlight by match slug (deep links)
feed.get('/by-slug/:slug', async (c) => {
  const authedUserId = c.get('authedUserId');
  if (!c.env.DB) return c.json({ error: 'Database not configured' }, 500);

  const matchSlug = c.req.param('slug');
  if (!matchSlug) return c.json({ error: 'Missing slug' }, 400);
  const highlight = await fetchHighlightBySlug(c.env.DB, matchSlug, authedUserId);
  if (!highlight) return c.json({ error: 'Not found' }, 404);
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
