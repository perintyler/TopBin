# @topbin/scorebat

Resolves ScoreBat embed wrappers to their underlying video URLs (usually YouTube).

ScoreBat's free API returns highlights as iframe embeds (`scorebat.com/embed/v/{id}`). These embeds wrap the actual video (typically YouTube) behind a loading screen with branding. This package reverse-engineers ScoreBat's resolution flow to extract the direct video URL at ETL time, so highlights render as native YouTube embeds instead.

## How it works

There are two resolution paths depending on what data we have: an embed ID, or a match page URL.

### Path 1: Embed resolution

When we have a ScoreBat embed (an iframe pointing to `scorebat.com/embed/v/{id}`), we can resolve the underlying video by walking ScoreBat's auth + encryption chain.

Every embed page contains a bootstrap token baked into the page JS. We extract that token, then exchange it with ScoreBat's `rftk` API for two things: a set of CloudFront signed cookies that grant access to the protected video API, and a "mixer" — a set of algorithm parameters needed to decrypt the response.

With the signed cookies, we call the video API at `/api/v2cf/video/mbv/{id}/`. This returns the video metadata (embed URL, watch URL, service name, etc.) in an encrypted form, along with a set of rules (`ncdd`) that describe which fields are encrypted and which algorithm to use.

We then apply the mixer to decrypt each field. The result gives us the actual YouTube embed URL, watch URL, service name, and ScoreBat's internal ID.

### Path 2: Match page resolution

Some ScoreBat highlights arrive as match page URLs (`scorebat.com/{team1}-vs-{team2}-live-stream/`) with no embed at all. This happens when the free API returns a link to the match page rather than a specific video embed.

These pages are React SPAs — the HTML is just a shell. The actual video data gets loaded client-side through a separate API. We discovered this flow by inspecting network traffic in Chrome DevTools (March 2026).

The match page also contains a bootstrap token (`inittk`), and the `rftk` exchange works the same way. The difference is the API endpoint: instead of fetching a single video by embed ID, we call `/api/v2cf/feed/match/{team1}/{team2}/` which returns all videos for that match.

The response contains an array of video entries. Each entry has a service code (`sv`) indicating the provider — `"bt"` means YouTube — and a source identifier (`si`) which is the YouTube video ID. Both fields are encrypted using the same mixer/ncdd system as the embed API, but the decryption rules use array notation (`v[*].si`, `v[*].id`) to target fields inside each video entry rather than top-level fields.

The team slugs come from the URL itself: `espanyol-vs-oviedo-live-stream` gives us `espanyol` and `oviedo`.

### Decryption

Both APIs encrypt their responses using the same three algorithms, selected per-field by the `ncdd` rules:

- **`s` (splice)** — Multi-layer base64 with injected garbage strings. The mixer provides position/length/content tuples. Decryption reverses the injections then base64-decodes.
- **`s2` (substitution)** — Caesar-cipher-like character substitution using a custom alphabet and offset from the mixer.
- **`n` (numeric)** — Digit substitution using a character-to-digit mapping derived from the mixer.

## Usage

```ts
import { extractEmbedId, resolveVideo, resolveVideos, buildEmbed } from '@topbin/scorebat';

// Extract embed ID from ScoreBat embed HTML
const id = extractEmbedId('<iframe src="https://www.scorebat.com/embed/v/69b597534c49d/">');
// → "69b597534c49d"

// Resolve single video
const video = await resolveVideo(id);
// → { embedUrl: "https://www.youtube.com/embed/dupPAvCZqmU?...",
//     watchUrl: "https://www.youtube.com/watch?v=dupPAvCZqmU",
//     service: "YouTube", serviceCode: "bt", id: "69b597534c49d" }

// Resolve multiple videos (fetches embed pages in parallel)
const results = await resolveVideos(["69b597534c49d", "69b7416a183f8"]);

// Build a direct iframe embed from the resolved URL
const embed = buildEmbed(video.embedUrl);
// → '<iframe src="https://www.youtube.com/embed/dupPAvCZqmU?..." ...></iframe>'

// Resolve from a match page URL (no embed ID needed)
import { resolveMatchPage, extractMatchSlugs } from '@topbin/scorebat';

extractMatchSlugs('https://www.scorebat.com/espanyol-vs-oviedo-live-stream/');
// → ["espanyol", "oviedo"]

const videos = await resolveMatchPage('https://www.scorebat.com/espanyol-vs-oviedo-live-stream/');
// → [{ id: "69afc2301a657", sourceId: "Fc3IEjj_-Ek", serviceCode: "bt", timestamp: 1773126192000 }]
// serviceCode "bt" = YouTube, sourceId is the YouTube video ID
```

## Fragility

This package reverse-engineers ScoreBat's client-side JS. It will break if they change their embed page structure, API endpoints, or encryption scheme. The `ScorebatExtractor` falls back to the original ScoreBat embed if resolution fails, so breakage degrades gracefully (back to the loading screen UX, not a hard failure).
