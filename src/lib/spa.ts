import { logger } from '@topbin/observability';
import type { Env } from '../env';

// Hashed filenames (e.g. index-SlE3LD-Y.js) are immutable — cache forever
const HASHED_ASSET_RE = /\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.(js|css)$/;

export async function serveSPA(env: Env, request: Request, pathname: string): Promise<Response> {
  if (!env.ASSETS) {
    logger.error('not_configured', { detail: 'ASSETS binding missing' });
    return new Response('Assets not configured', { status: 500 });
  }
  const origin = new URL(request.url).origin;
  // Try to serve the requested asset using a clean request (pathname only, no auth headers)
  const assetReq = new Request(new URL(pathname, origin).toString());
  const res = await env.ASSETS.fetch(assetReq);
  if (res.ok) {
    // Hashed assets are immutable — cache for 1 year
    if (HASHED_ASSET_RE.test(pathname)) {
      const resp = new Response(res.body, res);
      resp.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      return resp;
    }
    return res;
  }
  // SPA fallback — serve index.html for unknown paths (no-store to prevent caching HTML)
  const fallback = await env.ASSETS.fetch(new Request(new URL('/index.html', origin).toString()));
  const resp = new Response(fallback.body, fallback);
  resp.headers.set('Cache-Control', 'no-store');
  return resp;
}
