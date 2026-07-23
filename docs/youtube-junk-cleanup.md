# YouTube Junk Video Cleanup

## Status: Pending (2026-03-17)

17 video game simulation videos were ingested via the old YouTube Search API between Feb 28 and Mar 11. The RSS pipeline (switched Mar 12) is clean — no junk since.

Full audit with video IDs: `data/youtube-junk-audit.md`

## Cleanup SQL

Run against D1 production:

```sql
UPDATE highlights SET video_dead = 1
WHERE source IN ('youtube', 'youtube-shorts')
  AND (lower(title) LIKE '%simulation%'
    OR lower(title) LIKE '%pes 2%'
    OR lower(title) LIKE '%ea fc%'
    OR lower(title) LIKE '%ps5%'
    OR lower(title) LIKE '%gameplay%');
```

This marks the 17 rows as dead rather than deleting them. Affected videos are all PES 2021 / EA FC gameplay simulations, not real match highlights.
