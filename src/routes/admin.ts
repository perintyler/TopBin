import { Hono } from 'hono';
import type { Env } from '../env';

const admin = new Hono<{ Bindings: Env; Variables: { authedUserId: number | null; authedEmail: string | null } }>();

// Require developer flag for all admin routes
admin.use('*', async (c, next) => {
  const authedUserId = c.get('authedUserId');
  if (!authedUserId || !c.env.DB) return c.json({ error: 'Unauthorized' }, 401);

  const user = await c.env.DB.prepare('SELECT developer FROM users WHERE id = ?').bind(authedUserId).first<{ developer: number }>();
  if (!user?.developer) return c.json({ error: 'Forbidden' }, 403);

  return next();
});

// POST /mark-dead/:id — mark a highlight's video as dead (unwatchable)
admin.post('/mark-dead/:id', async (c) => {
  const id = c.req.param('id');
  if (!id) return c.json({ error: 'Missing id' }, 400);

  const result = await c.env.DB!.prepare(
    `UPDATE highlights SET video_dead = 1, video_dead_manual = 1 WHERE id = ? AND video_dead = 0`,
  ).bind(id).run();

  return c.json({ ok: true, changed: result.meta.changes > 0 });
});

// POST /unmark-dead/:id — undo a manual mark-dead
admin.post('/unmark-dead/:id', async (c) => {
  const id = c.req.param('id');
  if (!id) return c.json({ error: 'Missing id' }, 400);

  const result = await c.env.DB!.prepare(
    `UPDATE highlights SET video_dead = 0, video_dead_manual = 0 WHERE id = ? AND video_dead_manual = 1`,
  ).bind(id).run();

  return c.json({ ok: true, changed: result.meta.changes > 0 });
});

// GET /dead-highlights — list manually marked-dead highlights
admin.get('/dead-highlights', async (c) => {
  const rows = await c.env.DB!.prepare(`
    SELECT
      h.id, h.title, h.home_team AS homeTeam, h.away_team AS awayTeam,
      h.match_slug AS matchSlug, h.source, h.video_url AS videoUrl,
      h.published_at AS publishedAt
    FROM highlights h
    WHERE h.video_dead_manual = 1
    ORDER BY h.published_at DESC
    LIMIT 200
  `).all();

  return c.json(rows.results);
});

// GET /users — list all users with activity stats
admin.get('/users', async (c) => {
  const rows = await c.env.DB!.prepare(`
    SELECT
      u.id,
      u.email,
      u.name,
      u.picture,
      u.created_at AS createdAt,
      u.last_login_at AS lastLoginAt,
      u.developer,
      u.ghost,
      u.leagues,
      COALESCE(s.watched, 0) AS watched,
      COALESCE(s.total_views, 0) AS totalViews,
      COALESCE(s.liked, 0) AS liked,
      COALESCE(s.disliked, 0) AS disliked,
      s.last_active AS lastActive
    FROM users u
    LEFT JOIN (
      SELECT
        user_id,
        SUM(watched) AS watched,
        SUM(watched_count) AS total_views,
        SUM(liked) AS liked,
        SUM(disliked) AS disliked,
        MAX(COALESCE(watched_at, liked_at, disliked_at)) AS last_active
      FROM user_interactions
      GROUP BY user_id
    ) s ON s.user_id = u.id
    ORDER BY s.last_active DESC NULLS LAST, u.last_login_at DESC
  `).all();

  return c.json(rows.results);
});

export default admin;
