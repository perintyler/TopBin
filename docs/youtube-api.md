# YouTube Data API v3

Managed via Terraform (`terraform/google.tf`).

## What it does

The YouTube Data API key is used by the **highlight-cleaner** worker to check if YouTube videos are still alive and embeddable. It detects:

- Deleted videos (no items returned)
- Private videos (uploadStatus = rejected)
- Videos with embedding disabled by uploader (`embeddable: false`)

**Note:** Syndication blocks (content owner blocks embedding on third-party sites) are NOT detectable via the API because `embeddable` still returns `true`. These are caught client-side instead via the YouTube IFrame Player API `onError` event (error codes 101/150), which reports back to `POST /api/video-proxy/report-embed-blocked`.

## Infrastructure

| Resource | Value |
|----------|-------|
| GCP Project | `footlama-prod` |
| API | YouTube Data API v3 |
| API Key Name | `youtube-embed-check` |
| Key Restriction | YouTube API only |
| Quota | 10,000 units/day (free) |
| Cost per `videos.list` | 1 unit (can batch 50 IDs per call) |

## Where the key is used

- **highlight-cleaner worker** — `YOUTUBE_API_KEY` secret, used in `isYouTubeVideoAlive()` to call `videos?part=status`

## Embed block detection flow

```
YouTube embed iframe (client)
  → IFrame Player API fires onError(150) for syndication blocks
  → Frontend POSTs to /api/video-proxy/report-embed-blocked
  → Server marks highlight as video_dead = 1

highlight-cleaner cron (server, daily 6am UTC)
  → Checks YouTube videos via Data API v3 (status.embeddable)
  → Marks non-embeddable videos as video_dead = 1
```

## Managing

```bash
# View API key
cd terraform && terraform output youtube_api_key

# Test the key
curl "https://www.googleapis.com/youtube/v3/videos?id=VIDEO_ID&key=YOUR_KEY&part=status"

# Rotate key (destroy + recreate)
cd terraform && terraform taint google_apikeys_key.youtube && terraform apply
# Then update the worker secret:
cd workers/highlight-cleaner && echo "NEW_KEY" | pnpm wrangler secret put YOUTUBE_API_KEY
```
