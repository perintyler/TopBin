import { Hono } from 'hono';
import * as Sentry from '@sentry/cloudflare';
import type { Env } from './env';
import { SESSION_COOKIE, RETURN_COOKIE } from './env';
import { logger } from '@topbin/observability';
import { configureMetrics, trackApiRequest } from './lib/metrics';
import { isPublicPath, getSessionToken, verifySessionToken, getUserId, getCanonicalOrigin, getCookieAttributes, isPublicSharePath } from './middleware/auth';
import { loginPage } from './lib/login-page';
import { handleOGTags } from './lib/og-tags';
import { notifyVisit } from './lib/notifications';
import { serveSPA } from './lib/spa';

// Route imports
import auth from './routes/auth';
import feed from './routes/feed';
import matches from './routes/matches';
import stories from './routes/stories';
import interactions from './routes/interactions';
import etl from './routes/etl';
import video from './routes/video';
import admin from './routes/admin';
import misc from './routes/misc';

const app = new Hono<{ Bindings: Env; Variables: { authedEmail: string | null; authedUserId: number | null; authedGhost: boolean } }>();

// Configure logger + metrics middleware
app.use('*', async (c, next) => {
  logger.configure(c.env);
  configureMetrics(c.env.METRICS);
  logger.resetTags();
  logger.setTags({ worker: 'api', method: c.req.method, path: c.req.path });
  await next();
});

// Request timing middleware
app.use('*', async (c, next) => {
  const start = Date.now();
  await next();

  // Log API requests (skip static assets and health checks)
  if (c.req.path.startsWith('/api/') && c.req.path !== '/api/track') {
    const durationMs = Date.now() - start;
    const cacheStatus = c.res.headers.get('x-cache') ?? 'NONE';
    trackApiRequest(c.req.path, c.req.method, cacheStatus, durationMs, c.res.status);
    const result = logger.info('request', {
      status: c.res.status,
      duration_ms: durationMs,
      cache: cacheStatus,
    });
    if (result) c.executionCtx.waitUntil(result);
  }
});

// OG tags middleware (before auth)
app.use('*', async (c, next) => {
  if (!c.env.DB) return next();

  const url = new URL(c.req.url);
  const ogResponse = await handleOGTags(c.req.raw, url, c.env.DB);
  if (ogResponse) return ogResponse;

  return next();
});

// Normalize topbin hostnames so auth cookies are read from a single origin.
app.use('*', async (c, next) => {
  const url = new URL(c.req.url);
  const canonicalOrigin = getCanonicalOrigin(url);
  if (canonicalOrigin !== url.origin) {
    return c.redirect(`${canonicalOrigin}${url.pathname}${url.search}`, 308);
  }
  return next();
});

// Auth middleware
app.use('*', async (c, next) => {
  const url = new URL(c.req.url);
  const canonicalOrigin = getCanonicalOrigin(url);
  let authedEmail: string | null = null;
  let authedUserId: number | null = null;
  let authedGhost = false;
  const rawToken = getSessionToken(c.req.raw);
  if (rawToken) {
    authedEmail = await verifySessionToken(c.env.SESSION_SECRET ?? '', rawToken);
  }

  if (!authedEmail && c.req.method === 'GET' && url.pathname === '/api/me') {
    return c.json({ guest: true }, 200, { 'Cache-Control': 'private, no-store' });
  }

  if (isPublicSharePath(url.pathname) && authedEmail) {
    const shareMatch = url.pathname.match(/^\/highlights\/([^/]+)\/share\/?$/);
    if (shareMatch?.[1]) {
      const dest = new URL(`/highlights/${shareMatch[1]}`, canonicalOrigin);
      return c.redirect(dest.toString(), 302);
    }
  }

  if (!isPublicPath(url.pathname) && !isPublicSharePath(url.pathname) && c.env.GOOGLE_CLIENT_ID) {
    if (!authedEmail) {
      if (url.pathname.startsWith('/api/')) return c.json({ error: 'Unauthorized' }, 401);
      // Try silent Google auth first. If it fails (?auth_attempt=1), show login page.
      const alreadyAttempted = url.searchParams.get('auth_attempt') === '1';
      const returnUrl = new URL(url.pathname, canonicalOrigin);
      returnUrl.search = url.search;
      returnUrl.searchParams.delete('auth_attempt');
      const returnPath = `${returnUrl.pathname}${returnUrl.search}` || '/';
      const cookieAttrs = getCookieAttributes(url);
      const headers = new Headers();
      headers.append('Set-Cookie', `${RETURN_COOKIE}=${encodeURIComponent(returnPath)}; ${cookieAttrs}; Max-Age=600`);
      if (alreadyAttempted) {
        const resp = loginPage(canonicalOrigin);
        headers.forEach((v, k) => resp.headers.append(k, v));
        return resp;
      }
      return new Response(null, {
        status: 302,
        headers: { ...Object.fromEntries(headers.entries()), Location: `${canonicalOrigin}/auth/login?silent=1` },
      });
    }
  }

  if (authedEmail) {
    if (c.env.DB) {
      const userInfo = await getUserId(c.env.DB, authedEmail);
      authedUserId = userInfo?.id ?? null;
      authedGhost = userInfo?.ghost ?? false;
    }
    logger.setTags({ user: authedEmail });
  }

  c.set('authedEmail', authedEmail);
  c.set('authedUserId', authedUserId);
  c.set('authedGhost', authedGhost);

  return next();
});

// Visit tracking middleware
app.use('/', (c, next) => { notifyVisit(c.req.raw, c.env, c.get('authedEmail')); return next(); });
app.use('/h/*', (c, next) => { notifyVisit(c.req.raw, c.env, c.get('authedEmail')); return next(); });
app.use('/highlights/*', (c, next) => { notifyVisit(c.req.raw, c.env, c.get('authedEmail')); return next(); });

// Mount routes
app.route('/auth', auth);
app.route('/api/feed', feed);
app.route('/api/matches', matches);
app.get('/api/match-detail', matches.fetch.bind(matches)); // Map /api/match-detail to matches route
app.route('/api/stories', stories);
app.route('/api', interactions);
app.route('/api/admin', admin);
app.route('/api/etl', etl);
app.route('/api/video-proxy', video);
app.route('/api/videos', video);
app.route('/', misc); // Mount at root to handle both /api/* and /h/* routes

// SPA serving (catch-all for non-API routes)
app.get('*', async (c) => {
  if (c.req.path.startsWith('/api/')) {
    return c.notFound();
  }
  if (c.req.path === '/settings') {
    return c.redirect('/', 301);
  }
  return serveSPA(c.env, c.req.raw, c.req.path);
});

// Error handler
app.onError((err, c) => {
  Sentry.captureException(err);
  const errResult = logger.error('unhandled_error', err);
  if (errResult) c.executionCtx.waitUntil(errResult);
  return c.text('Internal Server Error', 500);
});

export default {
  fetch: app.fetch,
};
