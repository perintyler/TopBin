# Fullscreen Modal: Desktop Gradient Bleed-through

## Problem

On wide viewports (desktop), the fullscreen modal's gradient backdrop doesn't fully obscure underlying page content. The gradient fades directionally (top-to-bottom or bottom-to-top) but has no horizontal coverage, so bright content — video iframes, lineup card images, team badges — can show through on the sides.

This is most noticeable with embeds that have bright/colorful content (e.g. Brentford lineup cards, team formation graphics). Darker video frames (e.g. Paramount+ broadcasts) blend naturally and look fine.

## Context

- `FullscreenModal.svelte` uses a `<dialog>` element with a `.modal-gradient` child div for the visual backdrop
- The `::backdrop` pseudo-element is transparent (consumer owns the backdrop)
- The gradient values are directional fades from ~95% black to transparent
- On mobile this works well because the content fills the viewport width
- On desktop the `.modal-content` is no longer width-constrained (consumers control their own `max-width`), exposing the transparent gradient edges

## Why not just add a solid dark base layer?

We tried `rgba(0, 0, 0, 0.85)` and `rgba(0, 0, 0, 0.55)` as solid base layers behind the gradient. Both made the modal too opaque — the original design intentionally lets the video peek through the gradient for a layered depth effect.

## Possible fixes

1. **Hide video iframes when modal is open** — CSS rule like `body:has(dialog.fullscreen-modal) iframe { visibility: hidden }`. Eliminates the brightest bleed-through source without darkening the gradient.

2. **Radial gradient overlay** — Add a radial vignette that darkens edges while keeping the center transparent: `radial-gradient(ellipse at center, transparent 40%, rgba(0,0,0,0.7) 100%)`.

3. **Per-consumer backdrop** — Let StatsOverlay/NarrativeOverlay render their own full-width backdrop div with appropriate opacity, rather than relying on FullscreenModal's single gradient.

4. **Accept it** — The effect is subtle with most video content. Only lineup/formation graphics (which appear in a minority of embeds) create noticeable bleed-through.

## Current status

Shipped as-is (option 4). The visual impact is minor for most matches and matches the pre-migration behavior (the old `position: fixed` div had the same gradient values).
