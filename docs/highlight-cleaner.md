# Highlight Cleaner

Daily cron worker that keeps the highlights feed healthy.

## What it does

Two phases, run sequentially at **6am UTC**:

1. **Resolve unresolved ScoreBat embeds** — ScoreBat wraps YouTube videos in an encrypted embed. If resolution failed at ingest time (timeout, rate limit), this retries up to 20 per run via the ScoreBat decryption chain.

2. **Liveness checks** — Scans up to 500 highlights and marks dead ones (`video_dead = 1`). Checks by source type:
   - YouTube: Data API v3 `status.embeddable` + `uploadStatus` (requires `YOUTUBE_API_KEY` secret). Falls back to oEmbed if no key.
   - Streamff/Streamin: HEAD request to CDN
   - Direct video (mp4/webm): HEAD request
   - ScoreBat match pages: Fetches match feed API to verify videos exist
   - Other embeds: HEAD request to iframe src

## What it can't detect

**YouTube syndication blocks** — content owners (e.g. "Stream Monitor INTL") can block embedding on third-party domains. The API still reports `embeddable: true`. These are caught client-side instead: the VideoPlayer listens for YouTube IFrame Player API error 101/150 via `postMessage` and reports back to `POST /api/video-proxy/report-embed-blocked`.

## Key constraints

- Workers have a 30s CPU time limit on cron triggers — the 500-highlight cap prevents timeout
- ScoreBat resolution needs `api.scorebat.com` which only supports TLS 1.2 — works in production Workers but fails in local workerd
- The `YOUTUBE_API_KEY` is restricted to YouTube API only, 10k free units/day (each `videos.list` call = 1 unit, batches up to 50 IDs)

## Secrets

| Secret | Purpose |
|--------|---------|
| `YOUTUBE_API_KEY` | YouTube Data API v3 — video status checks |

## Operating

```bash
# Deploy
cd workers/highlight-cleaner && pnpm wrangler deploy

# Manual trigger
curl -X POST https://footlama-highlight-cleaner.platypus-0f4.workers.dev/run

# Health check
curl https://footlama-highlight-cleaner.platypus-0f4.workers.dev/health
```
