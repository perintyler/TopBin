import { Hono } from 'hono';
import type { Env } from '../env';
import { logger } from '@topbin/observability';
import { resolveVideo, resolveMatchPage, extractMatchSlugs } from '@topbin/scorebat';

const video = new Hono<{ Bindings: Env; Variables: { authedUserId: number | null } }>();

// Allowed proxy hostnames
const ALLOWED_VIDEO_HOSTS = ['video.twimg.com', 'cdn.streamain.com'];

// GET /resolve-streamain?id=... — resolve Streamain embed to direct CDN MP4 URL
// CDN URLs don't expire, so cache aggressively (7 days)
const STREAMAIN_CACHE_TTL = 7 * 24 * 60 * 60;

video.get('/resolve-streamain', async (c) => {
  const id = c.req.query('id');
  if (!id || !/^[a-zA-Z0-9]+$/.test(id)) return c.json({ error: 'Invalid id' }, 400);

  const cacheKey = `streamain:${id}`;

  // Check KV cache
  if (c.env.CACHE) {
    const cached = await c.env.CACHE.get(cacheKey);
    if (cached) return c.json({ url: cached });
  }

  try {
    const resp = await fetch(`https://streamain.com/embed/${id}`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    if (!resp.ok) return c.json({ error: 'Upstream error' }, resp.status);
    const html = await resp.text();
    const match = html.match(/https?:\/\/cdn\.streamain\.com\/[^"'\s]+\.mp4/);
    if (!match) return c.json({ error: 'No video found' }, 404);

    // Write to KV cache (non-blocking)
    if (c.env.CACHE) {
      c.executionCtx.waitUntil(
        c.env.CACHE.put(cacheKey, match[0], { expirationTtl: STREAMAIN_CACHE_TTL })
      );
    }

    return c.json({ url: match[0] });
  } catch {
    return c.json({ error: 'Failed to resolve' }, 500);
  }
});

// GET /resolve-scorebat?id=... — resolve ScoreBat embed to underlying video URL
// Cache resolved URLs for 24h since ScoreBat tokens rotate
const SCOREBAT_CACHE_TTL = 24 * 60 * 60;

video.get('/resolve-scorebat', async (c) => {
  const id = c.req.query('id');
  if (!id || !/^[a-f0-9]+$/.test(id)) return c.json({ error: 'Invalid id' }, 400);

  const cacheKey = `scorebat:${id}`;

  // Check KV cache
  if (c.env.CACHE) {
    const cached = await c.env.CACHE.get(cacheKey, 'json');
    if (cached) return c.json(cached);
  }

  try {
    const resolved = await resolveVideo(id);
    if (!resolved) return c.json({ error: 'Could not resolve' }, 404);

    const result = {
      embedUrl: resolved.embedUrl,
      watchUrl: resolved.watchUrl,
      service: resolved.service,
    };

    // Write to KV cache (non-blocking)
    if (c.env.CACHE) {
      c.executionCtx.waitUntil(
        c.env.CACHE.put(cacheKey, JSON.stringify(result), { expirationTtl: SCOREBAT_CACHE_TTL })
      );
    }

    return c.json(result);
  } catch {
    return c.json({ error: 'Failed to resolve' }, 500);
  }
});

// GET /resolve-scorebat-match?url=... — resolve ScoreBat match page to YouTube video
// Used when a highlight has a ScoreBat match page URL but no embed
const MATCH_CACHE_TTL = 24 * 60 * 60;

video.get('/resolve-scorebat-match', async (c) => {
  const matchUrl = c.req.query('url');
  if (!matchUrl) return c.json({ error: 'Missing url' }, 400);

  const slugs = extractMatchSlugs(matchUrl);
  if (!slugs) return c.json({ error: 'Invalid ScoreBat match URL' }, 400);

  const cacheKey = `scorebat-match:${slugs[0]}:${slugs[1]}`;

  // Check KV cache
  if (c.env.CACHE) {
    const cached = await c.env.CACHE.get(cacheKey, 'json');
    if (cached) return c.json(cached);
  }

  try {
    const videos = await resolveMatchPage(matchUrl);
    if (!videos.length) return c.json({ error: 'No videos found' }, 404);

    // Find the best YouTube video (sv "bt" = YouTube)
    const ytVideo = videos.find(v => v.serviceCode === 'bt');
    if (!ytVideo) return c.json({ error: 'No YouTube video found' }, 404);

    const result = {
      embedUrl: `https://www.youtube.com/embed/${ytVideo.sourceId}?rel=0&modestbranding=1&playsinline=1&showinfo=0&iv_load_policy=3&disablekb=1&autoplay=1&mute=1`,
      watchUrl: `https://www.youtube.com/watch?v=${ytVideo.sourceId}`,
      service: 'YouTube',
      videoId: ytVideo.sourceId,
    };

    // Write to KV cache (non-blocking)
    if (c.env.CACHE) {
      c.executionCtx.waitUntil(
        c.env.CACHE.put(cacheKey, JSON.stringify(result), { expirationTtl: MATCH_CACHE_TTL })
      );
    }

    return c.json(result);
  } catch {
    return c.json({ error: 'Failed to resolve' }, 500);
  }
});

// GET /?url=... — proxy video URLs to bypass CORS
// Forwards Range headers so browsers can seek and buffer efficiently
video.get('/', async (c) => {
  const videoUrl = c.req.query('url');
  if (!videoUrl) return c.text('Missing url param', 400);
  try {
    const parsed = new URL(videoUrl);
    if (!ALLOWED_VIDEO_HOSTS.includes(parsed.hostname)) {
      return c.text('Host not allowed', 403);
    }
  } catch {
    return c.text('Invalid URL', 400);
  }

  const upstreamHeaders: HeadersInit = { 'User-Agent': 'Mozilla/5.0' };
  const rangeHeader = c.req.header('Range');
  if (rangeHeader) upstreamHeaders['Range'] = rangeHeader;

  const upstream = await fetch(videoUrl, { headers: upstreamHeaders });
  if (!upstream.ok && upstream.status !== 206) return c.text('Upstream error', upstream.status);

  const responseHeaders: Record<string, string> = {
    'Content-Type': upstream.headers.get('Content-Type') || 'video/mp4',
    'Cache-Control': 'public, max-age=86400',
    'Accept-Ranges': 'bytes',
  };
  const contentLength = upstream.headers.get('Content-Length');
  if (contentLength) responseHeaders['Content-Length'] = contentLength;
  const contentRange = upstream.headers.get('Content-Range');
  if (contentRange) responseHeaders['Content-Range'] = contentRange;

  return c.body(upstream.body, upstream.status as 200 | 206, responseHeaders);
});

// GET /:key — serve video from R2
video.get('/:key', async (c) => {
  const authedUserId = c.get('authedUserId');
  if (!authedUserId) return c.json({ error: 'Unauthorized' }, 401);
  if (!c.env.VIDEOS) {
    logger.error('not_configured', { detail: 'VIDEOS R2 bucket missing' });
    return c.text('Video storage not configured', 500);
  }
  const key = decodeURIComponent(c.req.param('key'));
  if (!key) return c.text('Missing key', 400);
  const object = await c.env.VIDEOS.get(key);
  if (!object) return c.text('Not found', 404);
  return c.body(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType || 'video/mp4',
      'Content-Length': String(object.size),
      'Cache-Control': 'public, max-age=604800',
      'Accept-Ranges': 'bytes',
    },
  });
});

// POST /report-embed-blocked — client reports a YouTube embed that is blocked by content owner
// Marks the highlight's video as dead so it gets cleaned up.
// Requires both highlightId AND videoId for validation — the videoId must match
// the highlight's actual YouTube embed to prevent blind mark-as-dead attacks.
video.post('/report-embed-blocked', async (c) => {
  const body = await c.req.json<{ videoId?: string; highlightId?: string }>();
  const { videoId, highlightId } = body;
  if (!videoId || !highlightId) return c.json({ error: 'Missing videoId or highlightId' }, 400);
  // Validate videoId is a plausible YouTube video ID (alphanumeric, hyphens, underscores)
  if (!/^[a-zA-Z0-9_-]{5,20}$/.test(videoId)) return c.json({ error: 'Invalid videoId' }, 400);

  try {
    // Only mark dead if the highlight actually contains this YouTube video ID
    const result = await c.env.DB.prepare(
      `UPDATE highlights SET video_dead = 1
       WHERE id = ? AND video_dead = 0
         AND (video_url LIKE ? OR video_embed LIKE ?)`,
    ).bind(highlightId, `%${videoId}%`, `%${videoId}%`).run();

    return c.json({ ok: true, changed: result.meta.changes > 0 });
  } catch {
    return c.json({ error: 'Failed to update' }, 500);
  }
});

export default video;
