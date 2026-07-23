import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { queueHighlightUpsertById, queueMatchUpsertById, queueImportUpsertById, queueETLRunUpsertById, pruneDoneD1Outbox } from './outbox.js';
import { backfillMatchKeys } from './backfill.js';

let db: DatabaseSync;

export function getDb(): DatabaseSync {
  return db;
}

export const REPLICATED_HIGHLIGHT_COLUMNS = `
  id, source, title, home_team, away_team, home_score, away_score, league, league_code,
  video_url, video_embed, thumbnail_url, published_at, fetched_at, raw_json, match_date,
  match_slug, match_key, duration_seconds, import_id
`;

export const REPLICATED_MATCH_COLUMNS = `
  id, home_team, away_team, home_score, away_score, competition, competition_code,
  matchday, status, utc_date, events, statistics, fetched_at, match_key, import_id
`;

export const REPLICATED_IMPORT_COLUMNS = 'id, started_at, completed_at, trigger, summary';

export const REPLICATED_ETL_RUN_COLUMNS = 'id, started_at, completed_at, source, records_fetched, records_inserted, records_updated, error, import_id';

export function generateMatchSlug(): string {
  return crypto.randomBytes(6).toString('base64url'); // 8 chars, URL-safe
}

export function uniqueMatchSlug(): string {
  for (let i = 0; i < 5; i++) {
    const t = generateMatchSlug();
    const exists = db.prepare('SELECT 1 FROM highlights WHERE match_slug = ?').get(t);
    if (!exists) return t;
  }
  // Fallback to longer slug if collisions persist
  return crypto.randomBytes(9).toString('base64url');
}

export function withTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch { /* ignore */ }
    throw err;
  }
}

/** Parse a duration string like "15:45" or "1:02:30" into seconds */
export function parseDurationToSeconds(duration: string | undefined | null): number | null {
  if (!duration) return null;
  const parts = duration.split(':').map(Number);
  if (parts.some(isNaN)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

export function initDatabase(dbPath: string): void {
  db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');

  db.exec(`
    CREATE TABLE IF NOT EXISTS highlights (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      title TEXT NOT NULL,
      home_team TEXT NOT NULL,
      away_team TEXT NOT NULL,
      home_score INTEGER,
      away_score INTEGER,
      league TEXT NOT NULL DEFAULT 'Unknown',
      league_code TEXT,
      video_url TEXT,
      video_embed TEXT,
      thumbnail_url TEXT,
      published_at TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
      raw_json TEXT
    )
  `);

  db.exec(`CREATE INDEX IF NOT EXISTS idx_highlights_published ON highlights(published_at DESC)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_highlights_source ON highlights(source)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_highlights_league ON highlights(league)`);

  db.exec(`
    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      home_team TEXT NOT NULL,
      away_team TEXT NOT NULL,
      home_score INTEGER NOT NULL DEFAULT 0,
      away_score INTEGER NOT NULL DEFAULT 0,
      competition TEXT NOT NULL,
      competition_code TEXT NOT NULL,
      matchday INTEGER,
      status TEXT NOT NULL,
      utc_date TEXT NOT NULL,
      events TEXT,
      statistics TEXT,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  // Migration: add events/statistics columns if they don't exist
  try { db.exec('ALTER TABLE matches ADD COLUMN events TEXT'); } catch { /* ignore */ }
  try { db.exec('ALTER TABLE matches ADD COLUMN statistics TEXT'); } catch { /* ignore */ }

  // Migration: add match_date column to highlights
  try { db.exec('ALTER TABLE highlights ADD COLUMN match_date TEXT'); } catch { /* ignore */ }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_highlights_match_date ON highlights(match_date DESC)`);

  // Migration: add match_slug column to highlights
  try { db.exec('ALTER TABLE highlights ADD COLUMN match_slug TEXT'); } catch { /* ignore */ }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_highlights_match_slug ON highlights(match_slug)`);

  // Migration: add watched column to highlights
  try { db.exec('ALTER TABLE highlights ADD COLUMN watched INTEGER NOT NULL DEFAULT 0'); } catch { /* ignore */ }

  // Migration: add hearted column to highlights
  try { db.exec('ALTER TABLE highlights ADD COLUMN hearted INTEGER NOT NULL DEFAULT 0'); } catch { /* ignore */ }

  // Migration: add match_key column to highlights and matches
  try { db.exec('ALTER TABLE highlights ADD COLUMN match_key TEXT'); } catch { /* ignore */ }
  try { db.exec('ALTER TABLE matches ADD COLUMN match_key TEXT'); } catch { /* ignore */ }
  db.exec('CREATE INDEX IF NOT EXISTS idx_highlights_match_key ON highlights(match_key)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_matches_match_key ON matches(match_key)');

  // Backfill match_slugs for existing rows that don't have one
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const needsMatchSlug = db.prepare('SELECT id FROM highlights WHERE match_slug IS NULL').all() as any[];
  if (needsMatchSlug.length > 0) {
    const stmt = db.prepare('UPDATE highlights SET match_slug = ? WHERE id = ?');
    for (const row of needsMatchSlug) {
      stmt.run(uniqueMatchSlug(), row.id);
    }
    console.log(`[db] Backfilled match_slugs for ${needsMatchSlug.length} highlights`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS etl_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT,
      source TEXT NOT NULL,
      records_fetched INTEGER DEFAULT 0,
      records_inserted INTEGER DEFAULT 0,
      records_updated INTEGER DEFAULT 0,
      error TEXT
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS footystats_raw (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      url TEXT NOT NULL,
      match_id TEXT,
      page_type TEXT NOT NULL,
      league_slug TEXT,
      home_team TEXT,
      away_team TEXT,
      content TEXT NOT NULL,
      scraped_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(url, match_id)
    )
  `);

  // Migration: add processed column to footystats_raw
  try { db.exec('ALTER TABLE footystats_raw ADD COLUMN processed INTEGER NOT NULL DEFAULT 0'); } catch { /* ignore */ }

  db.exec(`
    CREATE TABLE IF NOT EXISTS fbref_raw (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      url TEXT NOT NULL,
      match_id TEXT,
      page_type TEXT NOT NULL,
      competition_code TEXT,
      home_team TEXT,
      away_team TEXT,
      content TEXT NOT NULL,
      scraped_at TEXT NOT NULL DEFAULT (datetime('now')),
      processed INTEGER NOT NULL DEFAULT 0,
      UNIQUE(url, match_id)
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      highlight_id TEXT,
      metadata TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  // Imports tracking table
  db.exec(`
    CREATE TABLE IF NOT EXISTS imports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT,
      trigger TEXT NOT NULL,
      summary TEXT
    )
  `);

  // Migration: add import_id column to highlights, matches, etl_runs
  try { db.exec('ALTER TABLE highlights ADD COLUMN import_id INTEGER REFERENCES imports(id)'); } catch { /* ignore */ }
  try { db.exec('ALTER TABLE matches ADD COLUMN import_id INTEGER REFERENCES imports(id)'); } catch { /* ignore */ }
  try { db.exec('ALTER TABLE etl_runs ADD COLUMN import_id INTEGER REFERENCES imports(id)'); } catch { /* ignore */ }

  // Migration: add duration_seconds column to highlights
  try { db.exec('ALTER TABLE highlights ADD COLUMN duration_seconds INTEGER'); } catch { /* ignore */ }

  db.exec(`
    CREATE TABLE IF NOT EXISTS d1_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      table_name TEXT NOT NULL,
      op TEXT NOT NULL,
      op_version INTEGER NOT NULL DEFAULT 1,
      payload_json TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 100,
      attempts INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      lease_expires_at TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      flushed_at TEXT
    )
  `);

  db.exec(`CREATE INDEX IF NOT EXISTS idx_d1_outbox_status_priority_id ON d1_outbox(status, priority, id)`);

  // Backfill: create a seed import and assign all existing rows to it
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const needsBackfill = db.prepare('SELECT COUNT(*) as count FROM highlights WHERE import_id IS NULL').get() as any;
  if (needsBackfill.count > 0) {
    withTransaction(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const highlightIds = db.prepare('SELECT id FROM highlights WHERE import_id IS NULL').all() as any[];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const matchIds = db.prepare('SELECT id FROM matches WHERE import_id IS NULL').all() as any[];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const etlRunIds = db.prepare('SELECT id FROM etl_runs WHERE import_id IS NULL').all() as any[];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const existing = db.prepare("SELECT id FROM imports WHERE trigger = 'seed' LIMIT 1").get() as any;
      const seedId = existing?.id ?? Number(
        db.prepare("INSERT INTO imports (trigger, completed_at, summary) VALUES ('seed', datetime('now'), ?)")
          .run(JSON.stringify({ note: 'Backfill import for all pre-existing rows' })).lastInsertRowid
      );
      db.prepare('UPDATE highlights SET import_id = ? WHERE import_id IS NULL').run(seedId);
      db.prepare('UPDATE matches SET import_id = ? WHERE import_id IS NULL').run(seedId);
      db.prepare('UPDATE etl_runs SET import_id = ? WHERE import_id IS NULL').run(seedId);
      queueImportUpsertById(seedId);
      for (const row of highlightIds) queueHighlightUpsertById(row.id);
      for (const row of matchIds) queueMatchUpsertById(row.id);
      for (const row of etlRunIds) queueETLRunUpsertById(row.id);
      console.log(`[db] Backfilled ${needsBackfill.count} highlights (+ matches, etl_runs) to seed import #${seedId}`);
    });
  }

  // Backfill match_key for existing rows
  backfillMatchKeys();

  const pruned = pruneDoneD1Outbox();
  if (pruned > 0) console.log(`[db] Pruned ${pruned} completed D1 outbox rows`);

  console.log('[db] Database initialized');
}
