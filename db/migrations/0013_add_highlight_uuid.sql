-- Add uuid column to highlights for clean URL routing
ALTER TABLE highlights ADD COLUMN uuid TEXT;

-- Backfill existing rows with hex(randomblob(16)) as a UUID-like value
UPDATE highlights SET uuid = lower(hex(randomblob(16))) WHERE uuid IS NULL;

-- Unique index on uuid
CREATE UNIQUE INDEX idx_highlights_uuid ON highlights(uuid);
