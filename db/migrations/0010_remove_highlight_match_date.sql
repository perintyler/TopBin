-- Migration: Remove redundant match_date column from highlights
-- We already join to matches table which has utc_date, so no need to duplicate

-- Drop the redundant column
ALTER TABLE highlights DROP COLUMN match_date;
