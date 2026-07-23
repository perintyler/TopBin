# YouTube RSS Separate Scheduling

## Overview

YouTube RSS runs on a **separate, more frequent schedule** (every 3 hours) compared to the main ETL workflow (every 12 hours). This provides fresher highlights while remaining extremely quota-efficient.

## Scheduling Details

### Production (Cloudflare Workers)

**Main ETL Workflow:**
- Schedule: `0 */12 * * *` (every 12 hours)
- Times: 00:00 UTC, 12:00 UTC
- Runs: Full ETL with all sources (reddit, scorebat, highlightly, YouTube RSS, etc.)

**YouTube RSS Only:**
- Schedule: `0 */3 * * *` (every 3 hours)
- Times: 00:00, 03:00, 06:00, 09:00, 12:00, 15:00, 18:00, 21:00 UTC
- Runs: Lightweight RSS fetch only (~10-30 seconds)

## Why Separate Schedules?

### Benefits

1. **Fresher Content**
   - Highlights appear within 1-3 hours of being uploaded
   - vs 6-12 hour delay with unified schedule

2. **Still Extremely Cheap**
   - 8 runs/day × ~2 quota units = **16 quota units/day**
   - vs 3,000+ units/day with Search API
   - Still **99.5% quota savings**

3. **Lightweight**
   - RSS fetching completes in 10-30 seconds
   - Doesn't require heavy match-fetching infrastructure
   - No impact on main ETL performance

4. **Better User Experience**
   - Users see highlights sooner after matches
   - More consistent coverage throughout the day

### Quota Usage Comparison

| Method | Frequency | Quota/Run | Quota/Day | % Savings |
|--------|-----------|-----------|-----------|-----------|
| Search API | 2×/day | 3,000 | 6,000 | baseline |
| RSS (12h) | 2×/day | 2 | 4 | 99.93% |
| **RSS (3h)** | **8×/day** | **2** | **16** | **99.73%** |

Even running 4× more frequently, we're still using **99.7% less quota** than the search API!

## Implementation

### Cloudflare Workers (`worker.ts`)

The `scheduled()` handler checks which cron pattern triggered it:

```typescript
async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
  const cron = controller.cron;

  if (cron === '0 */3 * * *') {
    // YouTube RSS only - lightweight, fast
    // Uses etl/extractors/highlights/youtube-rss.ts
    const storage = new D1Storage(env.DB);
    const matches = await storage.getMatchesMissingYouTubeHighlights();
    const result = await extractYouTubeRSSHighlights(matches, env.YOUTUBE_API_KEY);
    await storage.upsertHighlights(result.highlights);
  }

  if (cron === '0 */12 * * *') {
    // Full ETL workflow
    await env.ETL_WORKFLOW.create({
      params: { date, mode: 'incremental' },
    });
  }
}
```

## Manual Triggering

### HTTP API

```bash
POST /api/run-youtube-rss?limit=30
Header: x-footlama-job-token: <token>

Response: {
  "ok": true,
  "long": 15,
  "shorts": 8
}
```

### Direct Function Call

```typescript
import { extractYouTubeRSSHighlights } from './etl/extractors/highlights/youtube-rss';

const result = await extractYouTubeRSSHighlights(matches, apiKey);
console.log(`Found ${result.highlights.length} highlights`);
```

## Configuration

### Environment Variables

```bash
# Required for video details lookup
YOUTUBE_API_KEY=your_api_key_here
```

### Adjust Frequency

**Production (wrangler.toml):**
```toml
[triggers]
crons = [
  "0 */12 * * *",  # Main ETL
  "0 */2 * * *"    # YouTube RSS every 2 hours
]
```

## Monitoring

Watch the logs for these patterns:

```
[youtube-rss] Fetching for 28 matches across: PL, BL1, SA
[youtube-rss] Found 15 highlights, scanned 87 videos, 1 quota
[youtube-shorts-rss] Found 8 highlights, scanned 45 videos, 1 quota
```

## Key Files

- `packages/youtube-rss/src/` — Core RSS feed parser and video matcher (`@topbin/youtube`)
- `etl/extractors/highlights/youtube-rss.ts` — ETL extractor wrapping the package
- `etl/storage/d1.ts` — `getMatchesMissingYouTubeHighlights()` and `upsertHighlights()`
- `worker.ts` — Cron handler for the 3-hour schedule
- `wrangler.toml` — Cron trigger configuration
