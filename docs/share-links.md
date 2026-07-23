# Share Links

## How share links work

Share URLs follow the pattern `/highlights/{uuid}/share`. The `/share` suffix puts the app into share mode — a single-highlight view with no feed scrolling, no like/dislike buttons, and a "log in to topbin" CTA.

### Flow for social crawlers (Twitter, iMessage, Discord, etc.)

1. Crawler requests the share URL with a bot User-Agent (e.g. `Twitterbot/1.0`).
2. The OG tags middleware (`src/lib/og-tags.ts`) intercepts the request and returns HTML with match-specific `og:title`, `og:image`, etc.
3. The `og:image` points to `/api/og/{uuid}`, which renders a match card via Browser Rendering (headless Chrome) and returns a 1200x630 PNG.
4. If Browser Rendering fails, it falls back to the raw thumbnail URL, then to an SVG card.

### Flow for authenticated users

1. The auth middleware detects the session cookie.
2. If authenticated, the server redirects from `/highlights/{slug}/share` to `/highlights/{slug}` (the normal highlight view with full feed).

### Flow for unauthenticated users

1. No session cookie → share path is public, so auth is skipped.
2. The SPA loads in share mode: single highlight, events/stats/story buttons visible, "log in to topbin" pill at the bottom.
3. Video plays via public video proxy endpoints.
4. Tapping "log in to topbin" tries silent Google OAuth first (`prompt=none`), which often auto-authenticates without user interaction.

## iOS in-app browser behavior

When a user taps a share link in iMessage (or Instagram, Twitter, etc.), iOS opens it in **SFSafariViewController** — an in-app browser with a **separate cookie jar** from Safari.

This means:
- Even if the user is logged into topbin.live in Safari, the in-app browser has no session cookie.
- The server sees them as unauthenticated → no redirect to the full highlight view.
- The user sees the share view with the login CTA.

This is expected behavior, not a bug. The silent OAuth flow will usually auto-authenticate them via Google's shared auth state when they tap "log in to topbin".

There is no reliable way to share cookies between Safari and SFSafariViewController. Apple deprecated the `ASWebAuthenticationSession` cookie sharing in iOS 16+. Universal Links (which force Safari to open instead) require an iOS app.

## Public endpoints required for share links

These endpoints must remain public (no auth) for share links to work:

- `/api/feed/share/:slug` — returns highlight data (match info, video URL, story, events, stats)
- `/api/og/:slug` — returns the OG card image (PNG or SVG)
- `/api/video-proxy/*` — resolves video URLs (streamain, scorebat) and proxies video streams
- `/highlights/:slug/share` — the share page itself (served as SPA)

## Deploy verification

The `/api/health` endpoint returns `{ "status": "ok", "commit": "<short-hash>" }`. Use `scripts/check-deploy.sh` to compare the deployed commit against local HEAD.
