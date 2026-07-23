-- Ghost users: highlights are never marked as watched
ALTER TABLE users ADD COLUMN ghost INTEGER NOT NULL DEFAULT 0;
