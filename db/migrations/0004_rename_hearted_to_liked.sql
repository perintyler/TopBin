-- Rename hearted columns to liked in user_interactions table
ALTER TABLE user_interactions RENAME COLUMN hearted TO liked;
ALTER TABLE user_interactions RENAME COLUMN hearted_at TO liked_at;
