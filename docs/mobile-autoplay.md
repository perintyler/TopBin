# Mobile Video Autoplay

## Current State (2026-03-17)

Autoplay works reliably on desktop. On iOS, it works for some videos (confirmed with a Reddit highlight) but not consistently. Three iterations shipped:

1. Explicit `play()` with promise catch on `canplay` event
2. Guard with `video.paused` so it doesn't fight native `autoplay` on desktop
3. Svelte `use:autoplayAction` directive that calls `play()` 100ms after element mount

The `<video>` tag has all required attributes: `autoplay`, `muted`, `playsinline`, `webkit-playsinline`.

## Browser Autoplay Policies

### iOS Safari
- Requires `autoplay` + `muted` + `playsinline` attributes
- **Low Power Mode is a hard blocker** — no workaround. Safari fires a `suspend` event and refuses all autoplay, even muted inline video.
- No strict viewport-visibility requirement for the `autoplay` attribute
- Svelte's dynamic element insertion can cause Safari to miss the `autoplay` attribute — the `use:autoplayAction` works around this

### Chrome Android
- Requires `autoplay` + `muted` + `playsinline`
- **Video must be visible in the viewport** for the `autoplay` attribute to trigger
- **Data Saver mode blocks autoplay** entirely
- Programmatic `video.play()` attempts to play regardless of viewport but the promise may reject

### YouTube/ScoreBat Iframes
- Autoplay is controlled by the embedding platform, not us
- We set `autoplay=1&mute=1` params and `allow="autoplay; encrypted-media"` on iframes
- Mobile browsers may still block iframe autoplay — nothing we can do

## Open Issues

### Play button fallback for Low Power Mode
iOS Low Power Mode blocks all autoplay with no override. We should detect this via the `suspend` event and show a visible play button overlay so users can tap to start playback manually.

```js
video.addEventListener('suspend', () => {
  // Low Power Mode likely active — show play button
});
```

### YouTube iframe autoplay on mobile
YouTube's iframe embed does not reliably autoplay on mobile even with correct params. The existing "Watch on YouTube" fallback link (shown after 3s timeout) is the current mitigation. No better solution exists without YouTube's Player API (which has its own mobile restrictions).

## References
- https://developer.chrome.com/blog/autoplay
- https://webkit.org/blog/6784/new-video-policies-for-ios/
- https://pqina.nl/blog/fix-html-video-autoplay-not-working/
