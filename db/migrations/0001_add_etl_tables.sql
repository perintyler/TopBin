-- migrations/0001_add_etl_tables.sql
-- FootLama ETL Refactor: Add normalized stats and events tables

-- match_stats: Standardized stats (ONE value per stat per team per match)
CREATE TABLE IF NOT EXISTS match_stats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_key TEXT NOT NULL,
  stat_type TEXT NOT NULL,
  team TEXT NOT NULL CHECK(team IN ('home', 'away')),

  -- Standardized values (only ONE populated per row)
  value_decimal REAL,      -- For percentages (0.0-1.0), ratings, xG
  value_int INTEGER,       -- For counts (shots, passes, fouls)
  value_text TEXT,         -- For text values (formation: "4-3-3")

  -- Metadata
  unit TEXT NOT NULL,
  source TEXT NOT NULL,
  confidence REAL DEFAULT 1.0,

  -- Tracking
  fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
  import_id INTEGER REFERENCES imports(id),

  -- Ensure ONE value per stat per team per match
  UNIQUE(match_key, stat_type, team),

  -- Foreign key to matches table
  FOREIGN KEY(match_key) REFERENCES matches(match_key) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_match_stats_match_key ON match_stats(match_key);
CREATE INDEX IF NOT EXISTS idx_match_stats_stat_type ON match_stats(stat_type);
CREATE INDEX IF NOT EXISTS idx_match_stats_source ON match_stats(source);

-- stat_types: Standardization rules and conflict resolution
CREATE TABLE IF NOT EXISTS stat_types (
  stat_type TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  description TEXT,

  -- Standardization rules
  value_type TEXT NOT NULL CHECK(value_type IN ('decimal', 'int', 'text')),
  unit TEXT NOT NULL,
  decimal_places INTEGER,
  min_value REAL,
  max_value REAL,

  -- Conflict resolution (JSON array: first = highest priority)
  preferred_sources TEXT,        -- ["sofascore", "fbref", "espn"]

  -- Display metadata
  higher_is_better INTEGER DEFAULT 1,
  category TEXT
);

-- match_events: Normalized match events
CREATE TABLE IF NOT EXISTS match_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_key TEXT NOT NULL,
  source TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN ('goal', 'yellow_card', 'red_card', 'substitution')),
  minute INTEGER NOT NULL,
  extra_minute INTEGER,
  team TEXT NOT NULL CHECK(team IN ('home', 'away')),
  player TEXT,
  related_player TEXT,
  detail TEXT,
  fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
  import_id INTEGER REFERENCES imports(id),

  -- Foreign key to matches table
  FOREIGN KEY(match_key) REFERENCES matches(match_key) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_match_events_match_key ON match_events(match_key);
CREATE INDEX IF NOT EXISTS idx_match_events_type ON match_events(event_type);

-- Update etl_runs table to support workflow tracking
-- (The existing etl_runs table will be extended with new columns)
-- Add columns if they don't exist
ALTER TABLE etl_runs ADD COLUMN workflow_id TEXT;
ALTER TABLE etl_runs ADD COLUMN workflow_type TEXT;
ALTER TABLE etl_runs ADD COLUMN status TEXT;
ALTER TABLE etl_runs ADD COLUMN metadata TEXT;

-- Create index for workflow tracking
CREATE INDEX IF NOT EXISTS idx_etl_runs_workflow_id ON etl_runs(workflow_id);
CREATE INDEX IF NOT EXISTS idx_etl_runs_status ON etl_runs(status);
