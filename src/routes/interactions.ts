import { Hono } from 'hono';
import type { Env } from '../env';
import { logger } from '@topbin/observability';
import { invalidate } from '../lib/cache';

const interactions = new Hono<{ Bindings: Env; Variables: { authedUserId: number | null; authedGhost: boolean } }>();

function invalidateUserCaches(env: Env, userId: number, ctx: ExecutionContext) {
  if (env.CACHE) {
    ctx.waitUntil(Promise.all([
      invalidate(env.CACHE, `feed:${userId}`),
      invalidate(env.CACHE, `stories:${userId}`),
    ]));
  }
}

// POST /watched/:id
interactions.post('/watched/:id', async (c) => {
  const authedUserId = c.get('authedUserId');
  const authedGhost = c.get('authedGhost');
  if (!authedUserId || !c.env.DB) return c.json({ error: 'Unauthorized' }, 401);

  const id = c.req.param('id');
  if (!authedGhost) {
    await c.env.DB.prepare(
      `INSERT INTO user_interactions (user_id, highlight_id, watched, watched_count, watched_at)
       VALUES (?, ?, 1, 1, datetime('now'))
       ON CONFLICT(user_id, highlight_id) DO UPDATE SET watched = 1, watched_count = watched_count + 1, watched_at = datetime('now')`
    ).bind(authedUserId, id).run();
  }
  invalidateUserCaches(c.env, authedUserId, c.executionCtx);
  return c.json({ ok: true });
});

// DELETE /watched — reset watch history
interactions.delete('/watched', async (c) => {
  const authedUserId = c.get('authedUserId');
  if (!authedUserId || !c.env.DB) return c.json({ error: 'Unauthorized' }, 401);

  await c.env.DB.prepare('UPDATE user_interactions SET watched = 0, watched_count = 0 WHERE user_id = ?').bind(authedUserId).run();
  // Await cache invalidation directly so the next feed fetch sees fresh data
  if (c.env.CACHE) await Promise.all([
    invalidate(c.env.CACHE, `feed:${authedUserId}`),
    invalidate(c.env.CACHE, `stories:${authedUserId}`),
  ]);
  return c.json({ ok: true });
});

// POST /like/:id
interactions.post('/like/:id', async (c) => {
  const authedUserId = c.get('authedUserId');
  if (!authedUserId || !c.env.DB) return c.json({ error: 'Unauthorized' }, 401);

  const id = c.req.param('id');
  const result = await c.env.DB.prepare(
    `INSERT INTO user_interactions (user_id, highlight_id, liked, liked_at)
     VALUES (?, ?, 1, datetime('now'))
     ON CONFLICT(user_id, highlight_id) DO UPDATE
       SET liked = CASE WHEN liked = 1 THEN 0 ELSE 1 END,
           liked_at = CASE WHEN liked = 1 THEN NULL ELSE datetime('now') END
     RETURNING liked`
  ).bind(authedUserId, id).first<{ liked: number }>();
  const liked = !!(result?.liked);

  invalidateUserCaches(c.env, authedUserId, c.executionCtx);
  const likeResult = logger.info('like', { highlightId: id, liked });
  if (likeResult) c.executionCtx.waitUntil(likeResult);
  return c.json({ liked });
});

// POST /dislike/:id
interactions.post('/dislike/:id', async (c) => {
  const authedUserId = c.get('authedUserId');
  if (!authedUserId || !c.env.DB) return c.json({ error: 'Unauthorized' }, 401);

  const id = c.req.param('id');
  const result = await c.env.DB.prepare(
    `INSERT INTO user_interactions (user_id, highlight_id, disliked, disliked_at)
     VALUES (?, ?, 1, datetime('now'))
     ON CONFLICT(user_id, highlight_id) DO UPDATE
       SET disliked = CASE WHEN disliked = 1 THEN 0 ELSE 1 END,
           disliked_at = CASE WHEN disliked = 1 THEN NULL ELSE datetime('now') END
     RETURNING disliked`
  ).bind(authedUserId, id).first<{ disliked: number }>();
  const disliked = !!(result?.disliked);

  invalidateUserCaches(c.env, authedUserId, c.executionCtx);
  const dislikeResult = logger.info('dislike', { highlightId: id, disliked });
  if (dislikeResult) c.executionCtx.waitUntil(dislikeResult);
  return c.json({ disliked });
});

// POST /feedback
interactions.post('/feedback', async (c) => {
  const authedUserId = c.get('authedUserId');
  if (!authedUserId || !c.env.DB) return c.json({ error: 'Unauthorized' }, 401);

  const body = await c.req.json() as { highlightId: number; metadata?: unknown };
  const metadataStr = body.metadata && typeof body.metadata === 'object'
    ? JSON.stringify(body.metadata)
    : String(body.metadata ?? '');
  await c.env.DB.prepare(
    'INSERT INTO feedback (highlight_id, metadata, created_at) VALUES (?, ?, datetime(\'now\'))'
  ).bind(body.highlightId, metadataStr).run();
  return c.json({ ok: true });
});

export default interactions;
