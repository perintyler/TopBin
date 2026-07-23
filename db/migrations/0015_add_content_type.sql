-- Add content_type column to distinguish highlights from commentary/analysis
ALTER TABLE highlights ADD COLUMN content_type TEXT DEFAULT 'highlight';

-- Tag existing ESPN commentary (analysis, pressers, pundit segments)
UPDATE highlights SET content_type = 'commentary'
WHERE source = 'espn'
  AND NOT (
    lower(video_url) LIKE '%highlight%'
    OR lower(video_url) LIKE '%_hls_%'
    OR lower(title) LIKE '%highlight%'
    OR lower(title) LIKE '%goal%'
    OR lower(title) LIKE '%scores %'
    OR lower(title) LIKE '%scorer%'
  );
