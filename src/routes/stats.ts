import { Hono } from 'hono';
import type { Env } from '../env';

const stats = new Hono<{ Bindings: Env }>();

// GET / — fetch ETL run statistics
stats.get('/', async (c) => {
  if (!c.env.DB) return c.json({ error: 'Database not configured' }, 500);
  const runs = await c.env.DB.prepare('SELECT * FROM etl_runs ORDER BY started_at DESC LIMIT 10').all();
  return c.json(runs.results);
});

export default stats;
