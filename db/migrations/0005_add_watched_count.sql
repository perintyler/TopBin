-- Track how many times a highlight has been watched for smarter replay ordering
ALTER TABLE user_interactions ADD COLUMN watched_count INTEGER NOT NULL DEFAULT 0;

-- Backfill: set watched_count = 1 for all currently watched highlights
UPDATE user_interactions SET watched_count = 1 WHERE watched = 1;
