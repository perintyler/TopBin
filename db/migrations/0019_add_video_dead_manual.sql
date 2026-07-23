-- Track whether video_dead was set manually (by a developer) vs. automatically by the highlight cleaner
ALTER TABLE highlights ADD COLUMN video_dead_manual INTEGER NOT NULL DEFAULT 0;
