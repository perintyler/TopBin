-- Add developer flag to users
ALTER TABLE users ADD COLUMN developer INTEGER NOT NULL DEFAULT 0;

-- Set developer flag for tyler
-- Set developer flag for the first user (update email as needed)
UPDATE users SET developer = 1 WHERE rowid = 1;
