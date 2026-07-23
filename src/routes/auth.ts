import { Hono } from 'hono';
import type { Env } from '../env';
import { SESSION_COOKIE, OAUTH_STATE_COOKIE, RETURN_COOKIE } from '../env';
import { getCanonicalOrigin, getCookieAttributes, makeSessionToken } from '../middleware/auth';
import { loginPage } from '../lib/login-page';
import { notifyNewUser } from '../lib/notifications';
import { logger } from '@topbin/observability';

const auth = new Hono<{ Bindings: Env }>();

auth.get('/login', async (c) => {
  if (!c.env.GOOGLE_CLIENT_ID) {
    logger.error('auth_not_configured', { detail: 'missing GOOGLE_CLIENT_ID' });
    return c.text('Auth not configured', 500);
  }
  const state = crypto.randomUUID();
  const url = new URL(c.req.url);
  const origin = getCanonicalOrigin(url);
  const cookieAttrs = getCookieAttributes(url);
  const silent = url.searchParams.get('silent') === '1';
  const returnTo = url.searchParams.get('returnTo');
  const params = new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID,
    redirect_uri: `${origin}/auth/callback`,
    response_type: 'code',
    scope: 'openid email',
    state,
  });
  if (silent) params.set('prompt', 'none');
  c.header('Set-Cookie', `${OAUTH_STATE_COOKIE}=${state}; ${cookieAttrs}; Max-Age=600`, { append: true });
  if (returnTo && returnTo.startsWith('/')) {
    c.header('Set-Cookie', `${RETURN_COOKIE}=${encodeURIComponent(returnTo)}; ${cookieAttrs}; Max-Age=600`, { append: true });
  }
  return c.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`, 302);
});

auth.get('/callback', async (c) => {
  const env = c.env;
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.SESSION_SECRET) {
    logger.error('auth_not_configured', { detail: 'missing OAuth secrets for callback' });
    return c.text('Auth not configured', 500);
  }

  const url = new URL(c.req.url);
  const origin = getCanonicalOrigin(url);
  const cookieAttrs = getCookieAttributes(url);
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error');
  const state = url.searchParams.get('state');
  const cookie = c.req.header('Cookie') ?? '';
  const cookieState = cookie.match(new RegExp(`(?:^|;\\s*)${OAUTH_STATE_COOKIE}=([^;]+)`))?.[1];

  // Silent auth failed (prompt=none) — fall back to interactive login page
  if (error === 'interaction_required' || error === 'login_required') {
    const returnCookie = cookie.match(new RegExp(`(?:^|;\\s*)${RETURN_COOKIE}=([^;]+)`))?.[1];
    const returnTo = returnCookie ? decodeURIComponent(returnCookie) : '/';
    // Redirect to the original page with auth_attempt=1 so the middleware shows the login page
    const dest = new URL(returnTo, origin);
    dest.searchParams.set('auth_attempt', '1');
    return c.redirect(dest.toString(), 302);
  }

  if (!code || !state || state !== cookieState) {
    return c.text('Invalid OAuth state', 400);
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${origin}/auth/callback`,
      grant_type: 'authorization_code',
    }),
  });
  const tokenData = await tokenRes.json() as { id_token?: string; error?: string };
  if (!tokenData.id_token) {
    logger.error('auth_token_exchange_failed', { error_message: tokenData.error });
    return c.text('Token exchange failed', 500);
  }

  const tokenInfoRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${tokenData.id_token}`);
  if (!tokenInfoRes.ok) {
    logger.error('auth_token_verify_failed', { status: tokenInfoRes.status });
    return c.text('Token verification failed', 500);
  }
  const tokenInfo = await tokenInfoRes.json() as { email?: string; aud?: string; email_verified?: string };
  if (tokenInfo.aud !== env.GOOGLE_CLIENT_ID || tokenInfo.email_verified !== 'true') {
    logger.error('auth_token_verify_failed', { aud_mismatch: tokenInfo.aud !== env.GOOGLE_CLIENT_ID, email_verified: tokenInfo.email_verified });
    return c.text('Token verification failed', 500);
  }
  const email: string = tokenInfo.email ?? '';

  // Upsert user record; detect first-ever login for new-user notification
  if (env.DB) {
    const existing = await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first();
    await env.DB.prepare(
      `INSERT INTO users (email, last_login_at)
       VALUES (?, datetime('now'))
       ON CONFLICT(email) DO UPDATE SET last_login_at = datetime('now')`
    ).bind(email).run();
    if (!existing) {
      c.executionCtx.waitUntil(notifyNewUser(env, email));
    }
  }

  const sessionToken = await makeSessionToken(env.SESSION_SECRET, email);
  const returnCookie = cookie.match(new RegExp(`(?:^|;\\s*)${RETURN_COOKIE}=([^;]+)`))?.[1];
  const returnTo = returnCookie ? decodeURIComponent(returnCookie) : '/';

  c.header('Set-Cookie', `${SESSION_COOKIE}=${sessionToken}; ${cookieAttrs}; Max-Age=${60 * 60 * 24 * 30}`, { append: true });
  c.header('Set-Cookie', `${OAUTH_STATE_COOKIE}=; ${cookieAttrs}; Max-Age=0`, { append: true });
  c.header('Set-Cookie', `${RETURN_COOKIE}=; ${cookieAttrs}; Max-Age=0`, { append: true });
  return c.redirect(returnTo, 302);
});

auth.get('/logout', async (c) => {
  const cookieAttrs = getCookieAttributes(new URL(c.req.url));
  c.header('Set-Cookie', `${SESSION_COOKIE}=; ${cookieAttrs}; Max-Age=0`);
  return c.redirect('/', 302);
});

export default auth;
