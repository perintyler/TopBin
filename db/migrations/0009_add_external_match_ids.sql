-- Migration: Add external match ID columns to matches table
-- This allows us to store provider-specific match IDs (FotMob, SofaScore, ESPN)
-- for direct match lookup when league fixtures endpoint doesn't have the match

ALTER TABLE matches ADD COLUMN fotmob_match_id TEXT;
ALTER TABLE matches ADD COLUMN sofascore_match_id TEXT;
ALTER TABLE matches ADD COLUMN espn_match_id TEXT;

-- Create indexes for efficient lookups
CREATE INDEX IF NOT EXISTS idx_matches_fotmob_match_id ON matches(fotmob_match_id);
CREATE INDEX IF NOT EXISTS idx_matches_sofascore_match_id ON matches(sofascore_match_id);
CREATE INDEX IF NOT EXISTS idx_matches_espn_match_id ON matches(espn_match_id);
