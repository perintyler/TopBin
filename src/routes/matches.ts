import { Hono } from 'hono';
import type { Env } from '../env';
import { fetchMatchStats } from '@topbin/highlight-queue';

const matches = new Hono<{ Bindings: Env }>();

// GET /
matches.get('/', async (c) => {
  if (!c.env.DB) return c.json({ error: 'Database not configured' }, 500);

  const competition = c.req.query('competition');
  let query = 'SELECT * FROM matches';
  const params: string[] = [];
  if (competition) {
    query += ' WHERE competition_code = ?';
    params.push(competition);
  }
  query += ' ORDER BY utc_date DESC';
  const { results } = await c.env.DB.prepare(query).bind(...params).all();
  return c.json(results);
});

// GET /detail
matches.get('/detail', async (c) => {
  if (!c.env.DB) return c.json({ error: 'Database not configured' }, 500);

  const matchKey = c.req.query('matchKey');
  let match: Record<string, unknown> | null = null;
  if (matchKey) {
    match = await c.env.DB.prepare('SELECT * FROM matches WHERE match_key = ?').bind(matchKey).first();
  } else {
    const home = c.req.query('home');
    const away = c.req.query('away');
    const date = c.req.query('date');
    if (!home || !away || !date) return c.json({ error: 'Missing home, away, or date' }, 400);
    // Validate date is an ISO date prefix (e.g. "2026-03-26")
    if (!/^\d{4}-\d{2}-\d{2}/.test(date)) return c.json({ error: 'Invalid date format' }, 400);
    match = await c.env.DB.prepare(
      'SELECT * FROM matches WHERE home_team = ? AND away_team = ? AND utc_date LIKE ?'
    ).bind(home, away, `${date}%`).first();
  }
  if (!match) return c.json({ error: 'Match not found' }, 404);
  const mk = (match.match_key || matchKey) as string;
  if (mk) {
    const stats = await fetchMatchStats(c.env.DB, mk);
    (match as any).statistics = Object.keys(stats).length > 0 ? stats : null;
  }
  return c.json(match);
});

export default matches;
