# Icon Ball Position Mismatch

The login page inline SVG (`src/lib/login-page.ts:136`) has a slightly different ball position than the canonical icon (`app/public/assets/icon.svg` / `topbin_no_text.svg`).

| Source | cx | cy |
|--------|----|----|
| `icon.svg` (favicon/canonical) | 402 | 93 |
| Login page inline SVG | 398 | 100 |

The difference is 4px and 7px on a 512-wide canvas. Likely imperceptible at rendered size, but worth noting if the icon design is ever updated again.
