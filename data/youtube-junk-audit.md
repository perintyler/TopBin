# YouTube Junk Video Audit — 2026-03-17

## Summary

17 video game simulation videos were ingested into the `highlights` table between
Feb 28 and Mar 11. All came from the **old YouTube Search API** pipeline, which was
replaced by RSS feeds on Mar 10 (commit `329db3f`). Zero junk has been ingested
since the RSS switch on Mar 12.

**The current RSS pipeline is clean.** It only reads from 9 curated channels (see
`packages/youtube/src/rss/channels.ts`). No action needed on the RSS side.

These 17 rows should be deleted from D1 or marked `video_dead = 1`.

## Junk Videos (all video game simulations)

| ID | Title | Fetched | Source |
|----|-------|---------|--------|
| youtube-QZ_vk9YeNrY | Crystal Palace vs Wolverhampton \| PES21 Gameplay Simulation | 2026-02-28 | Old Search API |
| youtube-EJNbV6IVYJI | FAMALICÃO vs CASA PIA – Liga Portugal 25/26 \| PES 2021 | 2026-02-28 | Old Search API |
| youtube-Hhr4ZskyqCk | Real Oviedo vs Atletico De Madrid \| EA FC 26 \| PS5 4K HD | 2026-03-01 | Old Search API |
| youtube-_UqcxgO7kY0 | FAMALICÃO vs AROUCA – Liga Portugal 25/26 \| PES 2021 | 2026-03-07 | Old Search API |
| youtube-TgzSNTpHdkI | Sundowns vs Golden Arrows \| Video Game Simulation | 2026-03-07 | Old Search API |
| youtube-1XUF5I8bdh0 | Nantes vs Angers \| PES 2021 Gameplay Simulation | 2026-03-09 | Old Search API |
| youtube-osEOGSKbZIg | Genoa vs Roma \| PES 2021 Gameplay Simulation #shorts | 2026-03-10 | Old Search API |
| youtube-p_3BMxvJV20 | Brest vs Le Havre \| PES 2021 Gameplay Simulation #shorts | 2026-03-10 | Old Search API |
| youtube-wUVEVNPA7PA | Nice vs Rennes \| PES 2021 Gameplay Simulation #shorts | 2026-03-10 | Old Search API |
| youtube-S-6VOElEkNo | Lille vs Lorient \| PES 2021 Gameplay Simulation #shorts | 2026-03-10 | Old Search API |
| youtube-JIaEJKSvZYc | Lens vs Metz \| PES 2021 Gameplay Simulation #shorts | 2026-03-10 | Old Search API |
| youtube-KIKpayaFZ_s | NAC Breda vs Feyenoord \| PES 21 Simulation Gameplay | 2026-03-10 | Old Search API |
| youtube-kY0HBAtTEjQ | Union Berlin vs Werder Bremen \| PES 2021 Gameplay Simulation #shorts | 2026-03-10 | Old Search API |
| youtube-oS0NEYybhHA | TONDELA vs RIO AVE – Liga Portugal 25/26 \| PES 2021 | 2026-03-11 | Old Search API |
| youtube-jMna91WyG5M | Lazio vs Sassuolo \| PES 2021 Gameplay Simulation #shorts | 2026-03-11 | Old Search API |
| youtube-tskwpHwLt1I | Espanyol vs Real Oviedo \| PES 2021 Gameplay Simulation | 2026-03-11 | Old Search API |
| youtube-h_YGLY_SKOI | Espanyol vs Real Oviedo \| PES 2021 Gameplay Simulation #shorts | 2026-03-11 | Old Search API |

## Cleanup SQL

```sql
UPDATE highlights SET video_dead = 1
WHERE source IN ('youtube', 'youtube-shorts')
  AND (lower(title) LIKE '%simulation%'
    OR lower(title) LIKE '%pes 2%'
    OR lower(title) LIKE '%ea fc%'
    OR lower(title) LIKE '%ps5%'
    OR lower(title) LIKE '%gameplay%');
```
