-- Create stories table for AI-generated match narratives

CREATE TABLE IF NOT EXISTS stories (
  id TEXT PRIMARY KEY,
  match_key TEXT NOT NULL UNIQUE,
  narrative TEXT NOT NULL,
  key_moments TEXT,
  player_highlights TEXT,
  news_articles TEXT,
  match_events TEXT,
  match_statistics TEXT,
  generated_at TEXT NOT NULL DEFAULT (datetime('now')),
  model TEXT,
  tokens_input INTEGER,
  tokens_output INTEGER,
  highlight_count INTEGER DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(match_key) REFERENCES matches(match_key)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_stories_match_key ON stories(match_key);
CREATE INDEX IF NOT EXISTS idx_stories_generated_at ON stories(generated_at DESC);
