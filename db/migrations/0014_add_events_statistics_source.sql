-- Add source tracking for events and statistics columns on matches
-- Enables priority-based merge (fotmob > sofascore > espn)
ALTER TABLE matches ADD COLUMN events_source TEXT;
ALTER TABLE matches ADD COLUMN statistics_source TEXT;
