-- Baseline migration: represents the existing production schema.
-- All tables here already exist in production D1.
-- This file exists so wrangler d1 migrations tracks the starting point.

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  name TEXT,
  picture TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  trigger TEXT NOT NULL,
  summary TEXT
);

CREATE TABLE IF NOT EXISTS highlights (
  id TEXT PRIMARY KEY,
  source TEXT,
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
  import_id INTEGER REFERENCES imports(id)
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
  import_id INTEGER REFERENCES imports(id)
);

CREATE TABLE IF NOT EXISTS user_interactions (
  user_id INTEGER NOT NULL REFERENCES users(id),
  highlight_id TEXT NOT NULL REFERENCES highlights(id),
  watched INTEGER NOT NULL DEFAULT 0,
  hearted INTEGER NOT NULL DEFAULT 0,
  disliked INTEGER NOT NULL DEFAULT 0,
  watched_at TEXT,
  hearted_at TEXT,
  disliked_at TEXT,
  PRIMARY KEY (user_id, highlight_id)
);

CREATE TABLE IF NOT EXISTS etl_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  source TEXT NOT NULL,
  records_fetched INTEGER DEFAULT 0,
  records_inserted INTEGER DEFAULT 0,
  records_updated INTEGER DEFAULT 0,
  error TEXT,
  import_id INTEGER REFERENCES imports(id)
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  highlight_id INTEGER,
  metadata TEXT,
  created_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_user_interactions_user ON user_interactions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_interactions_highlight ON user_interactions(highlight_id);
CREATE INDEX IF NOT EXISTS idx_highlights_league_code ON highlights(league_code);
CREATE INDEX IF NOT EXISTS idx_highlights_match_slug ON highlights(match_slug);
CREATE INDEX IF NOT EXISTS idx_highlights_match_key ON highlights(match_key);
CREATE INDEX IF NOT EXISTS idx_matches_match_key ON matches(match_key);
CREATE INDEX IF NOT EXISTS idx_matches_utc_date ON matches(utc_date);
