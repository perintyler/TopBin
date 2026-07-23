# Authentication

Topbin uses Google OAuth 2.0 (OpenID Connect) for authentication. Any Google account can sign in — there is no allowlist.

## Flow

1. User visits a protected route.
2. The worker middleware checks for a valid `footlama_session` cookie.
3. If missing or expired, the middleware attempts a **silent auth** (`prompt=none`) redirect to `/auth/login?silent=1`. This succeeds instantly if the user already has an active Google session.
4. If silent auth fails (`interaction_required` / `login_required`), the user is redirected back to the original page with `?auth_attempt=1` and the login page is rendered.
5. On successful OAuth callback:
   - Google's `id_token` is verified via `https://oauth2.googleapis.com/tokeninfo`.
   - The `aud` claim is checked against `GOOGLE_CLIENT_ID` and `email_verified` must be `true`.
   - The user row is upserted into the `users` D1 table (`email`, `last_login_at`).
   - A new-user SMS notification fires via Selfping if this is the user's first login.
   - An HMAC-SHA-256 session token is issued as an `HttpOnly; Secure; SameSite=Lax` cookie valid for 30 days.

## Session token format

```
base64( email:timestamp_ms | base64(HMAC-SHA256(email:timestamp_ms)) )
```

The token is verified on every request by the auth middleware (`src/middleware/auth.ts`). Expired tokens (> 30 days) are rejected.

## Routes

| Route | Description |
|---|---|
| `GET /auth/login` | Initiates OAuth. Accepts `?silent=1` and `?returnTo=/path`. |
| `GET /auth/callback` | OAuth redirect URI. Exchanges code for token, issues session cookie. |
| `GET /auth/logout` | Clears the session cookie and redirects to `/`. |

## Public paths

The following bypass auth entirely:

- `/health`, `/api/health`
- `/auth/*`
- Static assets (`.js`, `.css`, `.svg`, images, fonts, `.json`, `.map`)
- `/assets/*`
- `/api/og/*` — OG images must be publicly fetchable for link previews
- `/api/video-proxy*` — video proxy for share links
- `/highlights/:id/share` and `/api/feed/share/:id` — public share pages

## Google Cloud project

- **Project:** `topbin` (`topbin-492518`)
- **OAuth client:** `Topbin` (Web application)
- **Client ID:** `1008095505163-653l70imiumpb0vds4iboh8tl5kf6ne9.apps.googleusercontent.com`
- **Authorized JS origin:** `https://topbin.live`
- **Redirect URI:** `https://topbin.live/auth/callback`
- **Audience:** External, In production (any Google account)

## Secrets

| Secret | Where stored | Notes |
|---|---|---|
| `GOOGLE_CLIENT_ID` | `wrangler.toml` `[vars]` | Not sensitive — public client ID |
| `GOOGLE_CLIENT_SECRET` | Cloudflare Worker secret | Set via `wrangler secret put GOOGLE_CLIENT_SECRET` |
| `SESSION_SECRET` | Cloudflare Worker secret | Used to sign/verify HMAC session tokens |

## New-user notifications

When a user logs in for the first time, an SMS is sent via Selfping (`SELFPING_API_KEY`). The notification fires in a `waitUntil` so it doesn't block the redirect. See `src/lib/notifications.ts` → `notifyNewUser`.
