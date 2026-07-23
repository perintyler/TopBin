# ScoreBat API Staleness

## Problem

ScoreBat's free API (`/api/feed`) returns a static "featured" list of ~50 highlights that rarely changes. The collector reports `scorebat:50` each run, but dedup catches them all because they're the same highlights every time.

ScoreBat was the highest-volume source when first integrated (30 highlights on Mar 14, 90% match rate), but now contributes zero new content per run.

## What's been tried

- **Mar 18**: Added match page resolution — fetches individual ScoreBat match pages for highlights without embed IDs. This provides a secondary path but doesn't fix the root issue of the main API being stale.
- **Mar 18**: Added liveness checks — validates that ScoreBat match pages actually have video content before persisting.

## Current status

- ScoreBat highlights **are served to users** (source filter removed Mar 17 in `ace6cab`)
- The ~37 highlights from Mar 13-14 are in D1 and visible in the feed
- No new highlights are being ingested from ScoreBat

## Root cause

ScoreBat's free API tier appears to return a curated/editorial feed, not a chronological one. The same featured highlights are returned on every request.

## Options

1. **Accept as one-time seed**: Use ScoreBat only for initial backfill, not ongoing collection. No code change needed — it's already effectively this.
2. **Per-league endpoint**: ScoreBat may have per-league feeds (e.g., `/api/feed/league/{id}`) that rotate more frequently. Would need API exploration.
3. **ScoreBat paid tier**: May offer a chronological or real-time feed. Would need to evaluate cost vs. value.
4. **Drop ScoreBat**: Remove the collector entirely and rely on YouTube RSS + Twitter for ongoing ingestion.

## Code references

- Collector: `packages/highlight-collector/src/extractors/scorebat.ts`
- Queue filter: `packages/highlight-queue/src/queue.ts` (no longer blocks ScoreBat)
- Liveness checks: added Mar 18
