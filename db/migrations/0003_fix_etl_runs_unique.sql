-- Fix: Add UNIQUE constraint on etl_runs.workflow_id
-- Required for ON CONFLICT(workflow_id) upsert in trackWorkflowRun

DROP TABLE IF EXISTS etl_runs;

CREATE TABLE etl_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workflow_id TEXT UNIQUE,
  workflow_type TEXT,
  source TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  records_fetched INTEGER DEFAULT 0,
  records_inserted INTEGER DEFAULT 0,
  records_updated INTEGER DEFAULT 0,
  error TEXT,
  metadata TEXT,
  import_id INTEGER REFERENCES imports(id)
);

CREATE INDEX IF NOT EXISTS idx_etl_runs_status ON etl_runs(status);
CREATE INDEX IF NOT EXISTS idx_etl_runs_workflow_type ON etl_runs(workflow_type);
