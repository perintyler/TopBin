/**
 * Integration tests for HighlightQueue using sql.js (in-process WASM SQLite).
 * D1 is SQLite under the hood, so the real SQL runs as-is through a thin adapter.
 *
 * Fixture data comes from prod (see pnpm test:setup / scripts/download-fixtures.ts).
 * Targeted tests that need precise control use seedHighlight() on top of the fixture DB.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HighlightQueue } from '../src/queue';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ─────────────────────────────────────────────────────────────────────────────
// Fixtures
// ─────────────────────────────────────────────────────────────────────────────

interface Fixtures {
  generated_at: string;
  highlights: Record<string, unknown>[];
  matches: Record<string, unknown>[];
  stories: Record<string, unknown>[];
}

function loadFixtures(): Fixtures {
  const fixturePath = resolve(__dirname, 'fixtures/fixtures.json');
  try {
    return JSON.parse(readFileSync(fixturePath, 'utf8'));
  } catch {
    throw new Error(
      'Fixture file not found. Run `pnpm test:setup` to download fixtures from R2.',
    );
  }
}

const FIXTURES = loadFixtures();

// ─────────────────────────────────────────────────────────────────────────────
// sql.js D1 adapter
// ─────────────────────────────────────────────────────────────────────────────

function sqlJsToObjects(result: ReturnType<Database['exec']>): Record<string, unknown>[] {
  if (!result.length) return [];
  const { columns, values } = result[0];
  return values.map(row => {
    const obj: Record<string, unknown> = {};
    columns.forEach((col, i) => { obj[col] = row[i]; });
    return obj;
  });
}

function makeD1(db: Database): D1Database {
  const execWithParams = (sql: string, params: unknown[]): Record<string, unknown>[] => {
    // sql.js db.exec() does not support parameterized queries.
    // Use prepare/bind/step for correct param binding.
    const stmt = db.prepare(sql);
    if (params.length > 0) stmt.bind(params as (string | number | null | Uint8Array)[]);
    const rows: Record<string, unknown>[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as Record<string, unknown>);
    }
    stmt.free();
    return rows;
  };

  const makeStatement = (sql: string, params: unknown[] = []) => ({
    bind: (...bindParams: unknown[]) => makeStatement(sql, bindParams),
    all: async () => {
      const results = execWithParams(sql, params);
      return { results, success: true, meta: {} };
    },
    first: async () => {
      const results = execWithParams(sql, params);
      return results[0] ?? null;
    },
    run: async () => {
      db.run(sql, params as (string | number | null)[]);
      return { success: true, meta: { changes: db.getRowsModified() } };
    },
  });

  return {
    prepare: (sql: string) => makeStatement(sql) as unknown as D1PreparedStatement,
    batch: async () => { throw new Error('batch not implemented'); },
    dump: async () => { throw new Error('dump not implemented'); },
    exec: async () => { throw new Error('exec not implemented'); },
  } as unknown as D1Database;
}

// ─────────────────────────────────────────────────────────────────────────────
// Schema
// ─────────────────────────────────────────────────────────────────────────────

const SCHEMA = `
CREATE TABLE IF NOT EXISTS highlights (
  id TEXT PRIMARY KEY,
  source TEXT,
  source_account TEXT,
  title TEXT,
  home_team TEXT,
  away_team TEXT,
  home_score INTEGER,
  away_score INTEGER,
  league TEXT,
  league_code TEXT,
  video_url TEXT,
  video_embed TEXT,
  thumbnail_url TEXT,
  published_at TEXT,
  fetched_at TEXT,
  raw_json TEXT,
  match_date TEXT,
  match_slug TEXT,
  match_key TEXT,
  duration_seconds INTEGER,
  import_id INTEGER,
  video_dead INTEGER NOT NULL DEFAULT 0,
  content_type TEXT DEFAULT 'highlight',
  uuid TEXT
);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  home_team TEXT,
  away_team TEXT,
  home_score INTEGER,
  away_score INTEGER,
  competition TEXT,
  competition_code TEXT,
  matchday TEXT,
  status TEXT,
  utc_date TEXT,
  events TEXT,
  statistics TEXT,
  fetched_at TEXT,
  match_key TEXT UNIQUE,
  import_id INTEGER
);

CREATE TABLE IF NOT EXISTS stories (
  id TEXT PRIMARY KEY,
  match_key TEXT NOT NULL UNIQUE,
  narrative TEXT NOT NULL,
  key_moments TEXT,
  player_highlights TEXT,
  generated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_interactions (
  user_id INTEGER NOT NULL,
  highlight_id TEXT NOT NULL,
  watched INTEGER NOT NULL DEFAULT 0,
  liked INTEGER NOT NULL DEFAULT 0,
  disliked INTEGER NOT NULL DEFAULT 0,
  watched_at TEXT,
  liked_at TEXT,
  disliked_at TEXT,
  watched_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, highlight_id)
);

CREATE TABLE IF NOT EXISTS match_stats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_key TEXT NOT NULL,
  stat_type TEXT NOT NULL,
  team TEXT NOT NULL,
  value_decimal REAL,
  value_int INTEGER,
  value_text TEXT
);
`;

// ─────────────────────────────────────────────────────────────────────────────
// DB helpers
// ─────────────────────────────────────────────────────────────────────────────

let SQL: SqlJsStatic;

beforeAll(async () => {
  SQL = await initSqlJs();
});

/** Shift an ISO date string forward so fixtures stay relative to "now" instead of aging out after 30 days. */
const FIXTURE_DATE_SHIFT_MS = Date.now() - Date.parse(FIXTURES.generated_at);
function shiftDate(val: unknown): unknown {
  if (typeof val !== 'string' || !val) return val;
  const parsed = Date.parse(val);
  if (Number.isNaN(parsed)) return val;
  return new Date(parsed + FIXTURE_DATE_SHIFT_MS).toISOString();
}

/** Create a fresh in-memory DB seeded with all prod fixture data. */
function fixtureDb(): Database {
  const db = new SQL.Database();
  db.run(SCHEMA);

  for (const m of FIXTURES.matches) {
    db.run(
      `INSERT OR IGNORE INTO matches
         (id, match_key, home_team, away_team, home_score, away_score,
          competition, competition_code, matchday, status, utc_date, events)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        m.match_key as string,   // use match_key as id too
        m.match_key, m.home_team, m.away_team, m.home_score, m.away_score,
        m.competition, m.competition_code, m.matchday, m.status, shiftDate(m.utc_date), m.events,
      ],
    );
  }

  for (const s of FIXTURES.stories) {
    db.run(
      `INSERT OR IGNORE INTO stories (id, match_key, narrative, key_moments, player_highlights)
       VALUES (?,?,?,?,?)`,
      [s.match_key as string, s.match_key, s.narrative, s.key_moments, s.player_highlights],
    );
  }

  for (const h of FIXTURES.highlights) {
    db.run(
      `INSERT OR IGNORE INTO highlights
         (id, source, source_account, home_team, away_team, league_code, match_key,
          published_at, video_url, video_embed, video_dead, duration_seconds, uuid, match_slug)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        h.id, h.source, h.source_account, h.home_team, h.away_team, h.league_code,
        h.match_key, shiftDate(h.published_at), h.video_url, h.video_embed, h.video_dead ?? 0,
        h.duration_seconds, h.uuid, h.match_slug,
      ],
    );
  }

  // The anonymized production export omits titles.
  db.run("UPDATE highlights SET title = 'Match highlights' WHERE title IS NULL");
  return db;
}

let idCounter = 0;
function nextId() { return `seed-${++idCounter}`; }

interface SeedOpts {
  id?: string;
  source?: string;
  leagueCode?: string;
  matchKey?: string;
  publishedAt?: string;
  matchDate?: string;
  withStory?: boolean;
  homeTeam?: string;
  awayTeam?: string;
}

function seedHighlight(db: Database, opts: SeedOpts = {}): string {
  const id = opts.id ?? nextId();
  const source = opts.source ?? 'reddit';
  const leagueCode = opts.leagueCode ?? 'PL';
  const matchKey = opts.matchKey ?? `${leagueCode}:h${id}:a${id}:2026-04-01`;
  const publishedAt = opts.publishedAt ?? new Date().toISOString();
  const matchDate = opts.matchDate ?? publishedAt;
  const homeTeam = opts.homeTeam ?? 'Arsenal';
  const awayTeam = opts.awayTeam ?? 'Liverpool';

  db.run(
    `INSERT OR IGNORE INTO matches (id, match_key, home_team, away_team, home_score, away_score,
       competition, competition_code, matchday, status, utc_date, events)
     VALUES (?,?,?,?,1,0,'Premier League',?,28,'FINISHED',?,'[]')`,
    [matchKey, matchKey, homeTeam, awayTeam, leagueCode, matchDate],
  );

  if (opts.withStory !== false) {
    db.run(
      `INSERT OR IGNORE INTO stories (id, match_key, narrative, key_moments, player_highlights)
       VALUES (?,?,'A great match.','[]','[]')`,
      [`s-${matchKey}`, matchKey],
    );
  }

  db.run(
    `INSERT INTO highlights
       (id, source, home_team, away_team, league_code, match_key,
        published_at, video_url, video_dead, uuid)
     VALUES (?,?,?,?,?,?,?,'https://example.com/vid.mp4',0,?)`,
    [id, source, homeTeam, awayTeam, leagueCode, matchKey, publishedAt, id],
  );

  db.run("UPDATE highlights SET title = 'Match highlights' WHERE id = ?", [id]);
  return id;
}

function markWatched(db: Database, userId: number, highlightId: string) {
  db.run(
    `INSERT OR REPLACE INTO user_interactions (user_id, highlight_id, watched, watched_count)
     VALUES (?,?,1,1)`,
    [userId, highlightId],
  );
}

function markDisliked(db: Database, userId: number, highlightId: string) {
  db.run(
    `INSERT OR REPLACE INTO user_interactions (user_id, highlight_id, disliked)
     VALUES (?,?,1)`,
    [userId, highlightId],
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────────

describe('HighlightQueue (integration — prod fixtures)', () => {

  // ─── Sanity check ────────────────────────────────────────────────────────────

  it('returns a full batch from the prod fixture dataset', async () => {
    const db = fixtureDb();
    const queue = new HighlightQueue(makeD1(db), 999, true);
    const result = await queue.pop();

    expect(result).not.toBeNull();
    expect(result!.bucket).toBe('weighted');
    expect(result!.highlights.length).toBeGreaterThanOrEqual(1);
  });

  it('returns up to BATCH_SIZE (16) highlights per pop', async () => {
    const db = fixtureDb();
    const queue = new HighlightQueue(makeD1(db), 999, true);
    const result = await queue.pop();

    expect(result!.highlights.length).toBeLessThanOrEqual(16);
  });

  it('hydrates highlights with camelCase fields and nested story/match', async () => {
    const db = fixtureDb();
    const queue = new HighlightQueue(makeD1(db), 999, true);
    const result = await queue.pop();
    const h = result!.highlights[0];

    expect(h.homeTeam).toBeDefined();
    expect(h.awayTeam).toBeDefined();
    expect(h.story).toBeDefined();
    expect((h.story as any).narrative).toBeTruthy();
    expect(h.match).toBeDefined();
  });

  // ─── Recency decay ───────────────────────────────────────────────────────────

  it('recency decay: recently-published highlights appear at position 0 more often', async () => {
    // The fixture set spans 0–53 days. Count how often position 0 is a fresh (<3d) vs stale (>14d) highlight.
    const cutoffFresh = new Date('2026-04-13').toISOString(); // 3 days ago
    const cutoffStale = new Date('2026-04-02').toISOString(); // 14 days ago

    let freshFirst = 0;
    let staleFirst = 0;

    for (let i = 0; i < 80; i++) {
      const db = fixtureDb();
      const queue = new HighlightQueue(makeD1(db), 999, true);
      const result = await queue.pop();
      const first = result?.highlights[0];
      if (!first) continue;
      const pub = first.publishedAt as string;
      if (pub >= cutoffFresh) freshFirst++;
      else if (pub < cutoffStale) staleFirst++;
    }

    expect(freshFirst).toBeGreaterThan(staleFirst);
  });

  // ─── Source boost ────────────────────────────────────────────────────────────

  it('source boost: official youtube/espn appear at position 0 more often than twitter/scorebat (age-controlled)', async () => {
    // Seed equal counts of same-age highlights from boosted vs unboosted sources.
    // Seeded on top of an empty DB so recency doesn't skew the result.
    const today = new Date().toISOString();
    let boostedFirst = 0;
    let otherFirst = 0;

    for (let i = 0; i < 80; i++) {
      idCounter = 0;
      const db = new SQL.Database();
      db.run(SCHEMA);

      const sources = ['youtube', 'espn', 'twitter', 'scorebat', 'youtube', 'espn', 'twitter', 'scorebat'];
      for (let j = 0; j < sources.length; j++) {
        seedHighlight(db, {
          source: sources[j],
          leagueCode: `L${j}`,
          matchKey: `L${j}:a${j}:b${j}:today`,
          publishedAt: today,
          matchDate: today,
        });
      }

      const queue = new HighlightQueue(makeD1(db), 999, true);
      const result = await queue.pop();
      const first = result?.highlights[0];
      if (!first) continue;
      if (first.source === 'youtube' || first.source === 'espn') boostedFirst++;
      else otherFirst++;
    }

    expect(boostedFirst).toBeGreaterThan(otherFirst);
  });

  // ─── Diversity ───────────────────────────────────────────────────────────────

  it('diversity: no two highlights share the same match_key in a batch', async () => {
    // Run several times — diversity must hold every time
    for (let i = 0; i < 10; i++) {
      const db = fixtureDb();
      const queue = new HighlightQueue(makeD1(db), 999, true);
      const result = await queue.pop();
      const matchKeys = result!.highlights.map(h => h.matchKey).filter(Boolean);
      const unique = new Set(matchKeys);
      expect(unique.size).toBe(matchKeys.length);
    }
  });

  it('diversity: no league_code appears more than twice in a batch', async () => {
    for (let i = 0; i < 10; i++) {
      const db = fixtureDb();
      const queue = new HighlightQueue(makeD1(db), 999, true);
      const result = await queue.pop();
      const counts = new Map<string, number>();
      for (const h of result!.highlights) {
        const lc = h.leagueCode as string;
        if (!lc || lc === 'null') continue;
        counts.set(lc, (counts.get(lc) ?? 0) + 1);
        expect(counts.get(lc)).toBeLessThanOrEqual(2);
      }
    }
  });

  // ─── Exclusions: watched ─────────────────────────────────────────────────────

  it('exclusions: watched highlights do not appear in the weighted bucket', async () => {
    const db = fixtureDb();
    const d1 = makeD1(db);

    // Watch all highlights in the fixture set for userId=1
    const allIds = FIXTURES.highlights.map(h => h.id as string);
    for (const id of allIds) markWatched(db, 1, id);

    // Seed one fresh unwatched highlight
    const unwatchedId = seedHighlight(db, { matchKey: 'PL:fresh:unwatched:2026-04-16' });

    const queue = new HighlightQueue(d1, 1);
    const result = await queue.pop();

    // weighted bucket should find the one unwatched highlight
    expect(result?.bucket).toBe('weighted');
    expect(result?.highlights.map(h => h.id)).toContain(unwatchedId);
    for (const id of allIds) {
      expect(result?.highlights.map(h => h.id)).not.toContain(id);
    }
  });

  it('exclusions: watched highlights are excluded for user A but visible to user B', async () => {
    const db = new SQL.Database();
    db.run(SCHEMA);

    // Seed 3 highlights
    const id1 = seedHighlight(db, { matchKey: 'PL:a1:b1:2026-04-16', leagueCode: 'PL' });
    const id2 = seedHighlight(db, { matchKey: 'CL:a2:b2:2026-04-16', leagueCode: 'CL' });
    const id3 = seedHighlight(db, { matchKey: 'BL1:a3:b3:2026-04-16', leagueCode: 'BL1' });

    const d1 = makeD1(db);

    // User 1 watches id1 and id2
    markWatched(db, 1, id1);
    markWatched(db, 1, id2);

    const resultUser1 = await new HighlightQueue(d1, 1).pop();
    const resultUser2 = await new HighlightQueue(d1, 2).pop();

    const idsUser1 = resultUser1!.highlights.map(h => h.id);
    const idsUser2 = resultUser2!.highlights.map(h => h.id);

    // User 1 should not see id1 or id2, but should see id3
    expect(idsUser1).not.toContain(id1);
    expect(idsUser1).not.toContain(id2);
    expect(idsUser1).toContain(id3);

    // User 2 should see all three
    expect(idsUser2).toContain(id1);
    expect(idsUser2).toContain(id2);
    expect(idsUser2).toContain(id3);
  });

  it('exclusions: watching a highlight removes it from the next pop (simulating real app flow)', async () => {
    const db = new SQL.Database();
    db.run(SCHEMA);

    // Seed 5 highlights across different match/league combinations
    const ids = ['PL', 'CL', 'BL1', 'PD', 'SA'].map((lc, i) =>
      seedHighlight(db, { matchKey: `${lc}:a${i}:b${i}:2026-04-16`, leagueCode: lc }),
    );
    const d1 = makeD1(db);

    // First pop — get initial batch
    const first = await new HighlightQueue(d1, 1).pop();
    const firstIds = new Set(first!.highlights.map(h => h.id as string));

    // Mark them all watched
    for (const id of firstIds) markWatched(db, 1, id as string);

    // Second pop — none of the first batch should reappear
    const second = await new HighlightQueue(d1, 1).pop();
    if (second && second.bucket !== 'least-watched') {
      for (const h of second.highlights) {
        expect(firstIds.has(h.id as string)).toBe(false);
      }
    }
  });

  it('exclusions: watching 0 highlights leaves all highlights available', async () => {
    const db = new SQL.Database();
    db.run(SCHEMA);
    const ids = ['PL', 'CL', 'BL1'].map((lc, i) =>
      seedHighlight(db, { matchKey: `${lc}:a${i}:b${i}:2026-04-16`, leagueCode: lc }),
    );

    const result = await new HighlightQueue(makeD1(db), 1).pop();
    const returnedIds = result!.highlights.map(h => h.id as string);

    for (const id of ids) {
      expect(returnedIds).toContain(id);
    }
  });

  it('exclusions: disliked highlights never appear', async () => {
    const db = fixtureDb();
    const d1 = makeD1(db);

    // Dislike the first 5 fixture highlights
    const dislikedIds = FIXTURES.highlights.slice(0, 5).map(h => h.id as string);
    for (const id of dislikedIds) markDisliked(db, 1, id);

    // Run several batches and confirm none of the disliked ones appear
    for (let i = 0; i < 5; i++) {
      const queue = new HighlightQueue(d1, 1);
      const result = await queue.pop();
      const ids = result?.highlights.map(h => h.id) ?? [];
      for (const id of dislikedIds) {
        expect(ids).not.toContain(id);
      }
    }
  });

  // ─── Fallback tiers ──────────────────────────────────────────────────────────

  it('fallback: unenriched bucket when no stories exist', async () => {
    const db = new SQL.Database();
    db.run(SCHEMA);

    // Seed highlights without stories
    for (let i = 0; i < 5; i++) {
      seedHighlight(db, {
        matchKey: `PL:x${i}:y${i}:2026-04-16`,
        withStory: false,
      });
    }

    const queue = new HighlightQueue(makeD1(db), 1);
    const result = await queue.pop();

    expect(result?.bucket).toBe('unenriched');
  });

  it('fallback: least-watched bucket when all highlights are watched', async () => {
    const db = fixtureDb();
    const d1 = makeD1(db);

    // Watch every fixture highlight for userId=1
    for (const h of FIXTURES.highlights) markWatched(db, 1, h.id as string);

    const queue = new HighlightQueue(d1, 1);
    const result = await queue.pop();

    expect(result?.bucket).toBe('least-watched');
    expect(result?.reset).toBe(true);
  });

  // ─── League filter ───────────────────────────────────────────────────────────

  it('league filter: only returns highlights from the requested league', async () => {
    // Find a league_code that exists in the fixture set
    const lc = FIXTURES.highlights.find(h => h.league_code && h.league_code !== 'null')?.league_code as string;
    expect(lc).toBeTruthy();

    const db = fixtureDb();
    const queue = new HighlightQueue(makeD1(db), 999, true, [lc]);
    const result = await queue.pop();

    expect(result).not.toBeNull();
    for (const h of result!.highlights) {
      expect(h.leagueCode).toBe(lc);
    }
  });

  it('league filter: selecting multiple leagues returns highlights from any of them', async () => {
    const db = new SQL.Database();
    db.run(SCHEMA);

    seedHighlight(db, { matchKey: 'PL:a:b:2026-04-16', leagueCode: 'PL' });
    seedHighlight(db, { matchKey: 'CL:c:d:2026-04-16', leagueCode: 'CL' });
    seedHighlight(db, { matchKey: 'BL1:e:f:2026-04-16', leagueCode: 'BL1' });

    const queue = new HighlightQueue(makeD1(db), 999, true, ['PL', 'CL']);
    const result = await queue.pop();

    expect(result).not.toBeNull();
    const leagues = result!.highlights.map(h => h.leagueCode);
    // All returned highlights must be PL or CL — BL1 must not appear
    for (const lc of leagues) {
      expect(['PL', 'CL']).toContain(lc);
    }
    expect(leagues).not.toContain('BL1');
  });

  it('league filter: excludes highlights from leagues not in the selection', async () => {
    const db = new SQL.Database();
    db.run(SCHEMA);

    // Seed 8 highlights: 4 PL, 4 SA (Serie A)
    for (let i = 0; i < 4; i++) {
      seedHighlight(db, { matchKey: `PL:t${i}a:t${i}b:2026-04-16`, leagueCode: 'PL' });
      seedHighlight(db, { matchKey: `SA:t${i}c:t${i}d:2026-04-16`, leagueCode: 'SA' });
    }

    const queue = new HighlightQueue(makeD1(db), 999, true, ['PL']);
    const result = await queue.pop();

    expect(result).not.toBeNull();
    for (const h of result!.highlights) {
      expect(h.leagueCode).toBe('PL');
    }
    // Should get exactly 4 PL highlights (capped at 2 per league by diversity, but PL has 4 across different matches)
    expect(result!.highlights.length).toBeLessThanOrEqual(4);
  });

  it('league filter: returns null when selected league has no highlights', async () => {
    const db = new SQL.Database();
    db.run(SCHEMA);

    // Seed only PL highlights
    seedHighlight(db, { matchKey: 'PL:a:b:2026-04-16', leagueCode: 'PL' });
    seedHighlight(db, { matchKey: 'PL:c:d:2026-04-16', leagueCode: 'PL' });

    // Request a league with no content
    const queue = new HighlightQueue(makeD1(db), 999, true, ['UCL']);
    const result = await queue.pop();

    expect(result).toBeNull();
  });

  it('league filter: interacts correctly with watched exclusions', async () => {
    const db = new SQL.Database();
    db.run(SCHEMA);

    // Seed 4 PL highlights (explicit IDs to avoid idCounter collisions) and 1 CL highlight
    const watchedIds = ['lf2-w1', 'lf2-w2', 'lf2-w3'];
    const unwatchedIds = ['lf2-u1', 'lf2-u2'];
    const clId = 'lf2-cl';

    for (let i = 0; i < watchedIds.length; i++) {
      seedHighlight(db, { id: watchedIds[i], matchKey: `PL:wa${i}:wb${i}:2026-04-16`, leagueCode: 'PL' });
    }
    for (let i = 0; i < unwatchedIds.length; i++) {
      seedHighlight(db, { id: unwatchedIds[i], matchKey: `PL:ua${i}:ub${i}:2026-04-16`, leagueCode: 'PL' });
    }
    seedHighlight(db, { id: clId, matchKey: 'CL:ca:cb:2026-04-16', leagueCode: 'CL' });

    const d1 = makeD1(db);

    // Watch the first 3 PL highlights for user 1
    for (const id of watchedIds) markWatched(db, 1, id);

    const queue = new HighlightQueue(d1, 1, false, ['PL']);
    const result = await queue.pop();

    expect(result).not.toBeNull();
    const ids = result!.highlights.map(h => h.id);

    // CL highlight must not appear (league filter)
    expect(ids).not.toContain(clId);

    // Watched PL highlights must not appear
    for (const id of watchedIds) {
      expect(ids).not.toContain(id);
    }

    // Unwatched PL highlights should appear (only 2 exist, both should show)
    for (const id of unwatchedIds) {
      expect(ids).toContain(id);
    }
  });

  // ─── Fresh mode ──────────────────────────────────────────────────────────────

  it('fresh mode: ignores watched status and always returns results', async () => {
    const db = fixtureDb();
    const d1 = makeD1(db);

    // Mark everything watched for userId=1
    for (const h of FIXTURES.highlights) markWatched(db, 1, h.id as string);

    const queue = new HighlightQueue(d1, 1, true); // fresh=true
    const result = await queue.pop();

    expect(result).not.toBeNull();
    expect(result!.highlights.length).toBeGreaterThan(0);
    expect(result!.bucket).toBe('weighted');
  });

  // ─── Multiple pops (no duplicate IDs) ────────────────────────────────────────

  it('successive pops exclude previously watched highlights', async () => {
    const db = fixtureDb();
    const d1 = makeD1(db);
    const seenIds = new Set<string>();

    // Pop batches and mark as watched each time, like the real app does
    for (let round = 0; round < 3; round++) {
      const queue = new HighlightQueue(d1, 1);
      const result = await queue.pop();
      if (!result || result.bucket === 'least-watched') break;

      for (const h of result.highlights) {
        expect(seenIds.has(h.id as string)).toBe(false);
        seenIds.add(h.id as string);
        markWatched(db, 1, h.id as string);
      }
    }

    expect(seenIds.size).toBeGreaterThan(0);
  });

  // ─── Decay magnitude ─────────────────────────────────────────────────────────

  it('decay magnitude: 7-day-old content scores well below same-day content', async () => {
    // Insert one fresh highlight and one 7-day-old highlight from the same source.
    // Run pop() many times and track how often each lands at position 0.
    // With DECAY_FACTOR=3.0: today score ~1.0, 7d score ~1/(1+21)=0.045 — ~22x difference.
    // We expect fresh to win position 0 at least 85% of the time.
    const fresh = new Date().toISOString();
    const sevenDaysAgo = new Date(Date.now() - 7 * 86400_000).toISOString();

    let freshFirst = 0;
    const RUNS = 100;

    for (let i = 0; i < RUNS; i++) {
      idCounter = 0;
      const db = new SQL.Database();
      db.run(SCHEMA);

      seedHighlight(db, { id: 'f', source: 'reddit', leagueCode: 'PL', matchKey: 'PL:a:b:fresh',   publishedAt: fresh,        matchDate: fresh });
      seedHighlight(db, { id: 'o', source: 'reddit', leagueCode: 'CL', matchKey: 'CL:c:d:old',     publishedAt: sevenDaysAgo, matchDate: sevenDaysAgo });

      const result = await new HighlightQueue(makeD1(db), 999, true).pop();
      if (result?.highlights[0]?.id === 'f') freshFirst++;
    }

    // Fresh should dominate — expect at least 80% win rate
    expect(freshFirst).toBeGreaterThanOrEqual(RUNS * 0.8);
  });

  it('decay magnitude: 1-day-old content beats 14-day-old content most of the time', async () => {
    const oneDayAgo    = new Date(Date.now() - 1 * 86400_000).toISOString();
    const fourteenAgo  = new Date(Date.now() - 14 * 86400_000).toISOString();

    let recentFirst = 0;
    const RUNS = 100;

    for (let i = 0; i < RUNS; i++) {
      idCounter = 0;
      const db = new SQL.Database();
      db.run(SCHEMA);

      seedHighlight(db, { id: 'r', source: 'espn', leagueCode: 'PL', matchKey: 'PL:a:b:recent', publishedAt: oneDayAgo,   matchDate: oneDayAgo });
      seedHighlight(db, { id: 's', source: 'espn', leagueCode: 'CL', matchKey: 'CL:c:d:stale',  publishedAt: fourteenAgo, matchDate: fourteenAgo });

      const result = await new HighlightQueue(makeD1(db), 999, true).pop();
      if (result?.highlights[0]?.id === 'r') recentFirst++;
    }

    // 1d score ~0.25, 14d score ~1/(1+42)=0.023 — ~11x difference; expect ≥75% win rate
    expect(recentFirst).toBeGreaterThanOrEqual(RUNS * 0.75);
  });

  it('puts a fresh match without a story ahead of an older narrated match', async () => {
    const db = new SQL.Database();
    db.run(SCHEMA);
    seedHighlight(db, { id: 'old', matchDate: new Date(Date.now() - 5 * 86400000).toISOString() });
    seedHighlight(db, { id: 'new', withStory: false });
    const batch = await new HighlightQueue(makeD1(db), 1).pop();
    expect(batch?.highlights.map(h => h.id)).toEqual(['new', 'old']);
    expect(batch?.highlights[0].story).toBeUndefined();
    expect(batch?.highlights[1].story).toBeDefined();
  });

  it('keeps a playable alternative when a recap is region restricted', async () => {
    const db = new SQL.Database();
    db.run(SCHEMA);
    for (const source of ['youtube', 'youtube-shorts']) {
      seedHighlight(db, { source, matchKey: 'PL:a:b' });
    }
    db.run("UPDATE highlights SET raw_json = ?, duration_seconds = 300 WHERE source = 'youtube'",
      [JSON.stringify({ regionRestriction: { allowed: ['GB'] } })]);
    for (const [country, expected] of [['US', 'youtube-shorts'], ['GB', 'youtube']]) {
      const batch = await new HighlightQueue(makeD1(db), 1, false, [], country).pop();
      expect(batch?.highlights.map(h => h.source)).toEqual([expected]);
    }
  });

  it('prefers a full recap to a Short for the same match', async () => {
    const db = new SQL.Database();
    db.run(SCHEMA);
    for (const source of ['youtube-shorts', 'youtube']) {
      seedHighlight(db, { source, matchKey: 'PL:a:b', withStory: false });
    }
    db.run("UPDATE highlights SET duration_seconds = CASE WHEN source = 'youtube' THEN 300 ELSE 30 END");
    const batch = await new HighlightQueue(makeD1(db), 1).pop();
    expect(batch?.highlights.map(h => h.source)).toEqual(['youtube']);
  });

  it('distinguishes Chelsea FC highlights from EA FC simulations', async () => {
    const db = new SQL.Database();
    db.run(SCHEMA);
    for (const id of ['club', 'game']) seedHighlight(db, { id, source: 'youtube' });
    db.run("UPDATE highlights SET title = 'Chelsea FC | Match Highlights' WHERE id = 'club'");
    db.run("UPDATE highlights SET title = 'Match Highlights (EA FC 27)' WHERE id = 'game'");
    const batch = await new HighlightQueue(makeD1(db), 1).pop();
    expect(batch?.highlights.map(h => h.id)).toEqual(['club']);
  });

  it('excludes stale, future, unresolved and simulated clips even on replay', async () => {
    const db = new SQL.Database();
    db.run(SCHEMA);
    for (const days of [29, -1]) {
      seedHighlight(db, { matchDate: new Date(Date.now() - days * 86400000).toISOString() });
    }
    seedHighlight(db, { id: 'fake', source: 'youtube' });
    db.run("UPDATE highlights SET title = 'Cup Highlights | PS5 Gameplay' WHERE id = 'fake'");
    seedHighlight(db, { id: 'fan', source: 'youtube-shorts' });
    db.run("UPDATE highlights SET title = 'Barça 2-1 Atleti: El fútbol habla' WHERE id = 'fan'");
    seedHighlight(db, { id: 'orphan', withStory: false });
    db.run("UPDATE highlights SET match_key = NULL WHERE id = 'orphan'");
    const queue = new HighlightQueue(makeD1(db), 1);
    expect(await queue.pop()).toBeNull();
    db.run('INSERT INTO user_interactions (user_id, highlight_id, watched) SELECT 1, id, 1 FROM highlights');
    expect(await queue.pop()).toBeNull();
  });

  it('batch composition: no single source dominates an entire batch', async () => {
    // Even if one source has many fresh clips, diversity should prevent monopoly
    for (let i = 0; i < 5; i++) {
      const db = fixtureDb();
      const queue = new HighlightQueue(makeD1(db), 999, true);
      const result = await queue.pop();
      const counts: Record<string, number> = {};
      for (const h of result!.highlights) {
        const src = h.source as string;
        counts[src] = (counts[src] ?? 0) + 1;
      }
      const max = Math.max(...Object.values(counts));
      const batchSize = result!.highlights.length;
      // No single source should take more than 60% of a batch
      expect(max / batchSize).toBeLessThan(0.6);
    }
  });

  // ─── null league_code handling ────────────────────────────────────────────────

  it('uses fixture leagues and filters club posts and reactions from linked clips', async () => {
    const db = new SQL.Database();
    db.run(SCHEMA);
    for (const [id, title] of [
      ['promo', 'Packages from our first team'],
      ['fan', 'Goldbridge REACTS to the winner'],
      ['old', 'Last time out at Craven Cottage: the winning goal'],
      ['valid', 'Superb effort is saved, brilliant finish!'],
    ]) {
      seedHighlight(db, { id, source: 'twitter', withStory: false });
      db.run('UPDATE highlights SET league_code = NULL, title = ? WHERE id = ?', [title, id]);
    }
    const result = await new HighlightQueue(makeD1(db), 1, false, ['PL']).pop();
    expect(result?.highlights.map(h => h.id)).toEqual(['valid']);
    expect(result?.highlights[0].leagueCode).toBe('PL');
  });

  it('null league_code: multiple null-league highlights can coexist in a batch', async () => {
    // The diversity filter skips null/missing league_code, so the max-2-per-league cap
    // should NOT apply — null-league highlights from different matches should stack freely.
    const db = new SQL.Database();
    db.run(SCHEMA);

    // Insert directly (bypassing seedHighlight's template-literal leagueCode) so the
    // league_code column is truly NULL in SQLite.
    const nowIso = new Date().toISOString();
    for (let i = 0; i < 10; i++) {
      const mk = `UNKNOWN:team${i}a:team${i}b:2026-04-16`;
      db.run(
        `INSERT OR IGNORE INTO matches (id, match_key, home_team, away_team, home_score, away_score,
           competition, competition_code, matchday, status, utc_date, events)
         VALUES (?,?,?,?,1,0,'Unknown League',NULL,1,'FINISHED',?,'[]')`,
        [mk, mk, `TeamA${i}`, `TeamB${i}`, nowIso],
      );
      db.run(
        `INSERT OR IGNORE INTO stories (id, match_key, narrative, key_moments, player_highlights)
         VALUES (?,?,'A match.','[]','[]')`,
        [`s-${mk}`, mk],
      );
      db.run(
        `INSERT INTO highlights (id, source, home_team, away_team, league_code, match_key,
           published_at, video_url, video_dead, uuid)
         VALUES (?,?,?,?,NULL,?,?,'https://example.com/v.mp4',0,?)`,
        [`nl${i}`, 'reddit', `TeamA${i}`, `TeamB${i}`, mk, nowIso, `nl${i}`],
      );
    }

    const queue = new HighlightQueue(makeD1(db), 999, true);
    const result = await queue.pop();

    // All 10 are eligible from different matches; batch should contain more than 2
    const nullCount = result!.highlights.filter(h => !h.leagueCode).length;
    expect(nullCount).toBeGreaterThan(2);
  });

  // ─── Least-watched ordering ───────────────────────────────────────────────────

  it('least-watched: returns highlights ordered by ascending watch count', async () => {
    const db = fixtureDb();
    const d1 = makeD1(db);

    // Mark all highlights watched, with varying watch counts for the first few
    const ids = FIXTURES.highlights.map(h => h.id as string);
    for (const id of ids) markWatched(db, 1, id);

    // Give specific watch counts to 3 highlights so we can check ordering
    const [id1, id2, id3] = ids;
    db.run(`UPDATE user_interactions SET watched_count = 5 WHERE user_id = 1 AND highlight_id = ?`, [id1]);
    db.run(`UPDATE user_interactions SET watched_count = 1 WHERE user_id = 1 AND highlight_id = ?`, [id2]);
    db.run(`UPDATE user_interactions SET watched_count = 3 WHERE user_id = 1 AND highlight_id = ?`, [id3]);

    const queue = new HighlightQueue(d1, 1);
    const result = await queue.pop();

    expect(result?.bucket).toBe('least-watched');
    // id2 (count=1) should appear before id1 (count=5)
    const returnedIds = result!.highlights.map(h => h.id as string);
    const idx2 = returnedIds.indexOf(id2);
    const idx1 = returnedIds.indexOf(id1);
    if (idx1 !== -1 && idx2 !== -1) {
      expect(idx2).toBeLessThan(idx1);
    }
  });
});

describe('short play feed', () => {
  it('isolates reviewed direct clips, rotates fixtures, and excludes queued and disliked clips', async () => {
    const db = new SQL.Database();
    db.run(SCHEMA);
    for (const id of ['a','b','c','long','promo','dead','dislike']) {
      seedHighlight(db, { id, source: 'twitter', matchKey: id === 'b' ? 'PL:a' : 'PL:' + id, withStory: false });
    }
    db.run("UPDATE highlights SET video_url='https://video.twimg.com/' || id || '.mp4', duration_seconds=21, content_type='play'");
    db.run("UPDATE highlights SET duration_seconds=61 WHERE id='long'");
    db.run("UPDATE highlights SET content_type='highlight' WHERE id='promo'");
    db.run("UPDATE highlights SET video_dead=1 WHERE id='dead'");
    markDisliked(db, 1, 'dislike');
    const queue = new HighlightQueue(makeD1(db), 1, false, ['PL']);
    const first = await queue.popPlays();
    expect(first?.highlights.map(h => h.matchKey).sort()).toEqual(['PL:a','PL:c']);
    const ids = first!.highlights.map(h => String(h.id));
    const next = await queue.popPlays(ids);
    expect(next?.highlights).toHaveLength(1);
    expect(ids).not.toContain(next!.highlights[0].id);
    for (const id of ['a','b','c']) markWatched(db, 1, id);
    expect(await queue.popPlays(ids)).toBeNull();
    expect((await queue.popPlays())?.bucket).toBe('plays-replay');
    expect(await new HighlightQueue(makeD1(db), 1, false, ['SA']).popPlays()).toBeNull();
  });
});
