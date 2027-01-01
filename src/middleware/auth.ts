import type { Env } from '../env';
import { SESSION_COOKIE, SESSION_MAX_AGE_MS } from '../env';

// ── Auth helpers ──────────────────────────────────────────────────────────────

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function makeSessionToken(secret: string, email: string): Promise<string> {
  const payload = `${email}:${Date.now()}`;
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const sigB64 = btoa(String.fromCharCode(...new Uint8Array(sig)));
  return btoa(`${payload}|${sigB64}`);
}

export async function verifySessionToken(secret: string, token: string): Promise<string | null> {
  try {
    const decoded = atob(token);
    const lastPipe = decoded.lastIndexOf('|');
    const payload = decoded.slice(0, lastPipe);
    const sigB64 = decoded.slice(lastPipe + 1);
    const sigBytes = Uint8Array.from(atob(sigB64), c => c.charCodeAt(0));
    const key = await hmacKey(secret);
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(payload));
    if (!valid) return null;
    const parts = payload.split(':');
    const email = parts[0];
    const issuedAt = parseInt(parts[1], 10);
    if (Date.now() - issuedAt > SESSION_MAX_AGE_MS) return null;
    return email;
  } catch {
    return null;
  }
}

export function getSessionToken(request: Request): string | null {
  const cookie = request.headers.get('Cookie') ?? '';
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  return match ? match[1] : null;
}

export function getCanonicalOrigin(url: URL): string {
  if (url.hostname === 'www.topbin.live') {
    return `https://topbin.live`;
  }
  return url.origin;
}

export function getCookieAttributes(url: URL): string {
  const attrs = ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/'];
  if (url.hostname === 'topbin.live' || url.hostname.endsWith('.topbin.live')) {
    attrs.push('Domain=topbin.live');
  }
  return attrs.join('; ');
}

export function isPublicSharePath(pathname: string): boolean {
  return /^\/highlights\/[^/]+\/share\/?$/.test(pathname) || /^\/api\/feed\/share\/[^/]+\/?$/.test(pathname);
}

export function isPublicPath(pathname: string): boolean {
  if (pathname === '/' || pathname === '/api/feed/batch' || pathname === '/api/team-logos' ||
    /^\/highlights\/[^/]+(?:\/(?:stats|events))?\/?$/.test(pathname) ||
    /^\/api\/feed\/by-slug\/[^/]+$/.test(pathname)) return true;
  if (pathname === '/health' || pathname === '/api/health' || pathname.startsWith('/auth/') || pathname === '/privacy') return true;
  // Allow static assets through without auth
  if (/\.(js|css|svg|png|jpg|jpeg|gif|webp|ico|woff2?|json|map)(\?|$)/i.test(pathname)) return true;
  if (pathname.startsWith('/assets/')) return true;
  // OG images must be public so crawlers can fetch them for link previews
  if (pathname.startsWith('/api/og/')) return true;
  // Video proxy endpoints must be public so share links can play videos
  if (pathname.startsWith('/api/video-proxy')) return true;
  return false;
}

export async function getUserId(db: D1Database, email: string): Promise<{ id: number; ghost: boolean } | null> {
  try {
    const row = await db.prepare('SELECT id, ghost FROM users WHERE email = ?').bind(email).first<{ id: number; ghost: number }>();
    if (!row) return null;
    return { id: row.id, ghost: row.ghost === 1 };
  } catch {
    // Fallback: D1 read replicas may not have the ghost column yet
    const row = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: number }>();
    if (!row) return null;
    return { id: row.id, ghost: false };
  }
}
