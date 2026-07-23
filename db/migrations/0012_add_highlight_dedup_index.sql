-- Dedup index: prevent duplicate highlights per source+video_url

-- First, clean up user_interactions referencing duplicate highlights we're about to remove
DELETE FROM user_interactions WHERE highlight_id IN (
  SELECT id FROM highlights WHERE rowid NOT IN (
    SELECT MIN(rowid) FROM highlights WHERE video_url IS NOT NULL
    GROUP BY source, video_url
  ) AND video_url IS NOT NULL
);

-- Clean existing dupes (keep earliest by rowid)
DELETE FROM highlights WHERE rowid NOT IN (
  SELECT MIN(rowid) FROM highlights WHERE video_url IS NOT NULL
  GROUP BY source, video_url
) AND video_url IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_highlights_source_video_url
  ON highlights(source, video_url)
  WHERE video_url IS NOT NULL;
