# Dynamic OG Share Images

When a Topbin highlight link is shared in iMessage, Slack, Twitter, etc., social crawlers see a branded preview card instead of a raw video thumbnail.

## How it works

1. **Social crawler hits the link** (e.g., `/highlights/{uuid}/share`)
2. **OG tags middleware** (`src/lib/og-tags.ts`) detects the crawler UA and returns HTML with `og:image` pointing to `/api/og/{uuid}`
3. **`GET /api/og/:slug`** (`src/routes/misc.ts`):
   - Checks KV cache (`og:{slug}`) for a previously generated PNG
   - If miss: queries D1 for match data, builds an HTML card, sends it to the browser-fetch worker for screenshot
   - Caches the PNG in KV for 7 days
   - Falls back to raw thumbnail redirect if Browser Rendering fails

4. **Browser-fetch worker** (`workers/browser-fetch/src/index.ts`):
   - `POST /screenshot` accepts `{ html, width, height }`
   - Renders with `@cloudflare/puppeteer` at 1200x630
   - Returns PNG bytes

## The OG card

The generated image is 1200x630 and includes:
- Match thumbnail as background (35% opacity)
- Dark gradient overlay
- League badge (pill, blue text)
- Score in large gradient text (white → blue → purple)
- Team names
- "topbin" brand mark

Fonts: Inter (loaded from Google Fonts at render time).

## Caching

- **KV**: `og:{slug}` → PNG bytes, TTL 7 days
- **HTTP**: `Cache-Control: public, max-age=86400`
- First request per highlight is slow (~2-5s for Browser Rendering). Subsequent requests are fast (KV hit).

## Failure modes

- **Browser Rendering unavailable/rate-limited**: Falls back to 302 redirect to raw `thumbnail_url`
- **No thumbnail**: Returns 404
- **Google Fonts CDN slow**: Card renders with system sans-serif fallback

## Testing

Share a link like `https://topbin.live/highlights/{uuid}/share` in Slack or iMessage and check the preview card. To bust the cache, delete the KV key:

```sh
npx wrangler kv key delete --namespace-id=<your-kv-namespace-id> "og:{slug}"
```

## Known limitations

- First render per highlight is slow (Browser Rendering cold start)
- Browser Rendering has session limits on the free tier
- If many new highlights are shared simultaneously, could hit rate limits
- Inter font must load from Google Fonts CDN at render time; no local font fallback
