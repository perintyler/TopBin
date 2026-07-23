ALTER TABLE highlights RENAME COLUMN token TO match_slug;
DROP INDEX IF EXISTS idx_highlights_token;
CREATE INDEX IF NOT EXISTS idx_highlights_match_slug ON highlights(match_slug);
