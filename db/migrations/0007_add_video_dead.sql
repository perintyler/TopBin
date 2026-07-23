-- Add video_dead flag to exclude highlights whose videos have been taken down
ALTER TABLE highlights ADD COLUMN video_dead INTEGER NOT NULL DEFAULT 0;
