import { resolveVideo, resolveMatchPage, extractEmbedId, buildEmbed, extractMatchSlugs } from '@topbin/scorebat';

interface Env {
  DB: D1Database;
  CACHE?: KVNamespace;
  YOUTUBE_API_KEY?: string;
}

export interface HighlightRow {
  id: string;
  video_url: string | null;
  video_embed: string | null;
  source: string | null;
}

/** Check if a direct video URL is still alive via HEAD request. */
async function isDirectVideoAlive(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(6000) });
    return ![404, 410].includes(res.status);
  } catch {
    // A timeout or rate limit does not make a video permanently dead.
    return true;
  }
}

/** Check if a YouTube video is alive and embeddable.
 *  Uses the Data API v3 when an API key is available (checks status.embeddable),
 *  otherwise falls back to oEmbed (can't detect embed blocks). */
async function isYouTubeVideoAlive(videoId: string, apiKey?: string): Promise<boolean> {
  if (apiKey) {
    try {
      const res = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?id=${videoId}&key=${apiKey}&part=status`,
      );
      if (!res.ok) return false;
      const data = await res.json() as { items?: { status?: { embeddable?: boolean; uploadStatus?: string } }[] };
      if (!data.items || data.items.length === 0) return false;
      const status = data.items[0].status;
      if (!status) return false;
      if (status.uploadStatus === 'rejected' || status.uploadStatus === 'deleted') return false;
      if (status.embeddable === false) return false;
      return true;
    } catch {
      return true; // API error — assume alive rather than false-positive dead
    }
  }
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`,
    );
    return res.ok;
  } catch {
    return false;
  }
}

/** Extract YouTube video ID from an embed iframe src or watch URL. */
function extractYouTubeId(input: string): string | null {
  const embedMatch = input.match(/youtube(?:-nocookie)?\.com\/embed\/([^?"&/]+)/);
  if (embedMatch) return embedMatch[1];
  const watchMatch = input.match(/youtube\.com\/watch\?v=([^&]+)/);
  if (watchMatch) return watchMatch[1];
  const liveMatch = input.match(/youtube\.com\/live\/([^?&]+)/);
  if (liveMatch) return liveMatch[1];
  return null;
}

/** Check if a streamff/streamin video is alive by checking the CDN. */
async function isStreamffAlive(url: string): Promise<boolean> {
  const m = url.match(/(?:streamff\.(?:link|com)|streamin\.link)\/v\/([a-zA-Z0-9]+)/);
  if (!m) return true; // not a streamff URL, can't check
  try {
    const res = await fetch(`https://cdn.streamff.one/${m[1]}.mp4`, { method: 'HEAD', redirect: 'follow' });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Check if a ScoreBat match page URL has any available videos.
 * ScoreBat pages always return 200 (SPA shell), so HEAD checks are useless.
 * Instead, we fetch the page to get inittk, exchange for signed access,
 * and check if the match feed API returns any videos.
 */
async function isScorebatPageAlive(pageUrl: string): Promise<boolean> {
  const slugMatch = pageUrl.match(/scorebat\.com\/([a-z0-9-]+)-vs-([a-z0-9-]+)-live-stream/i);
  if (!slugMatch) return true; // can't parse, assume alive

  try {
    // Step 1: Get inittk from page
    const pageRes = await fetch(pageUrl, {
      headers: { 'User-Agent': 'FootLama/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!pageRes.ok) return false;
    const html = await pageRes.text();
    const tkMatch = html.match(/inittk["']?\s*[:=]\s*["']([^"']+)/);
    if (!tkMatch) return false;

    // Step 2: Exchange for signed access
    const rftkRes = await fetch('https://api.scorebat.com/rftk/', {
      method: 'POST',
      headers: {
        'User-Agent': 'FootLama/1.0',
        'Content-Type': 'application/x-www-form-urlencoded',
        'Referer': 'https://www.scorebat.com/',
        'Origin': 'https://www.scorebat.com',
      },
      body: `inittk=${encodeURIComponent(tkMatch[1])}`,
      signal: AbortSignal.timeout(8000),
    });
    if (!rftkRes.ok) return false;
    const rftkData = await rftkRes.json() as { response?: { cfcc?: Record<string, string> } };
    const cfcc = rftkData.response?.cfcc;
    if (!cfcc) return false;

    // Step 3: Check match feed for videos
    const params = new URLSearchParams(cfcc);
    const feedUrl = `https://www.scorebat.com/api/v2cf/feed/match/${slugMatch[1]}/${slugMatch[2]}/?${params}`;
    const feedRes = await fetch(feedUrl, {
      headers: { 'User-Agent': 'FootLama/1.0', 'Referer': pageUrl },
      signal: AbortSignal.timeout(8000),
    });
    if (!feedRes.ok) return false;
    const feedData = await feedRes.json() as { response?: { v?: unknown[] } };
    const videos = feedData.response?.v;
    return Array.isArray(videos) && videos.length > 0;
  } catch {
    return false;
  }
}

/** Extract iframe src from embed HTML. */
function extractEmbedSrc(html: string): string | null {
  const match = html.match(/<iframe[^>]+src=["']([^"']+)["']/i);
  return match?.[1] ?? null;
}

/** Check if an embed iframe src is still alive via HEAD request. */
async function isEmbedSrcAlive(src: string): Promise<boolean> {
  try {
    const res = await fetch(src, { method: 'HEAD', redirect: 'follow' });
    // Some embed hosts return 200 even for dead videos, but 404/410/403 are definitive
    return res.status !== 404 && res.status !== 410 && res.status !== 403;
  } catch {
    return false;
  }
}

/**
 * Check whether a highlight's video is still alive.
 * Returns true if the video appears to still be available.
 */
export async function isVideoAlive(row: HighlightRow, youtubeApiKey?: string): Promise<boolean> {
  const { video_url, video_embed } = row;

  // Check YouTube first (from either url or embed)
  const ytSource = video_embed || video_url || '';
  const ytId = extractYouTubeId(ytSource);
  if (ytId) {
    return isYouTubeVideoAlive(ytId, youtubeApiKey);
  }

  // Check streamff/streamin URLs via CDN
  if (video_url && /(?:streamff\.(?:link|com)|streamin\.link)\/v\//i.test(video_url)) {
    return isStreamffAlive(video_url);
  }

  // Check direct video URLs (.mp4, .webm, .m3u8, etc.)
  if (video_url && /\.(mp4|webm|ogg|mov|m3u8)(\?|$)/i.test(video_url)) {
    return isDirectVideoAlive(video_url);
  }

  // Reddit DASH URLs — check MPD manifest liveness
  if (video_url && /v\.redd\.it\//i.test(video_url)) {
    const idMatch = video_url.match(/v\.redd\.it\/([a-zA-Z0-9]+)/);
    if (!idMatch) return false;
    try {
      const res = await fetch(`https://v.redd.it/${idMatch[1]}/DASHPlaylist.mpd`, { method: 'HEAD' });
      return res.ok;
    } catch {
      return false;
    }
  }

  // Check ScoreBat match page URLs (not embeds, just landing pages)
  if (video_url && /scorebat\.com\/.*-live-stream/i.test(video_url) && !video_embed) {
    return isScorebatPageAlive(video_url);
  }

  // Check embed iframe src for other providers (Streamable, Streamja, Dailymotion)
  if (video_embed) {
    const src = extractEmbedSrc(video_embed);
    if (src && !src.includes('scorebat.com')) {
      // Skip Scorebat — their embeds are aggregators and HEAD checks aren't reliable
      return isEmbedSrcAlive(src);
    }
  }

  // If we can't determine, assume alive (don't kill highlights we can't check)
  return true;
}

const BATCH_SIZE = 50;

const SCOREBAT_CACHE_TTL = 24 * 60 * 60; // 24 hours

/**
 * Backfill Reddit highlights: convert bare v.redd.it URLs to HLS playlists.
 * DASH (DASHPlaylist.mpd) is broken on iOS (no MSE pre-iOS 17).
 * HLS works natively on iOS Safari and via hls.js on Android/desktop.
 */
export async function backfillRedditHls(db: D1Database): Promise<{ updated: number }> {
  const { results } = await db.prepare(`
    SELECT id, video_url FROM highlights
    WHERE source = 'reddit'
      AND video_url LIKE '%v.redd.it/%'
      AND video_url NOT LIKE '%HLSPlaylist.m3u8%'
      AND video_dead = 0
    ORDER BY published_at DESC
  `).all<{ id: string; video_url: string }>();

  if (results.length === 0) return { updated: 0 };

  let updated = 0;
  for (const row of results) {
    if (updated >= 100) break;
    const m = row.video_url.match(/v\.redd\.it\/([a-zA-Z0-9]+)/);
    if (!m) continue;
    const hlsUrl = `https://v.redd.it/${m[1]}/HLSPlaylist.m3u8`;
    // Keep aliases intact for historic links and interactions. Another row can
    // already own this rendition, including one updated earlier in this batch.
    const result = await db.prepare(`UPDATE OR IGNORE highlights SET video_url = ?
      WHERE id = ? AND source = 'reddit' AND video_url = ?`)
      .bind(hlsUrl, row.id, row.video_url).run();
    updated += result.meta.changes;
  }

  return { updated };
}

/**
 * Resolve unresolved ScoreBat highlights to their underlying YouTube/Dailymotion URLs.
 * Handles both embed-style (scorebat.com/embed/v/<id>) and match-page-style URLs.
 * Prioritizes highlights from the last 7 days. Writes resolved results to KV cache.
 */
async function resolveUnresolvedScorebat(db: D1Database, cache?: KVNamespace): Promise<{ resolved: number; failed: number }> {
  // Fetch unresolved embed-style highlights (still pointing at ScoreBat embed wrapper)
  const { results: embedRows } = await db.prepare(`
    SELECT id, video_url, video_embed
    FROM highlights
    WHERE source = 'scorebat'
      AND video_embed LIKE '%scorebat.com/embed%'
      AND video_embed NOT LIKE '%youtube.com%'
      AND video_embed NOT LIKE '%dailymotion.com%'
      AND video_dead = 0
    ORDER BY published_at DESC
    LIMIT 50
  `).all<{ id: string; video_url: string | null; video_embed: string }>();

  // Fetch unresolved match-page-style highlights (video_url is a ScoreBat match page, no useful embed)
  const { results: matchPageRows } = await db.prepare(`
    SELECT id, video_url, video_embed
    FROM highlights
    WHERE source = 'scorebat'
      AND video_url LIKE '%scorebat.com/%-vs-%-live-stream%'
      AND (video_embed IS NULL OR video_embed LIKE '%scorebat.com/embed%')
      AND video_embed NOT LIKE '%youtube.com%'
      AND video_dead = 0
    ORDER BY published_at DESC
    LIMIT 20
  `).all<{ id: string; video_url: string; video_embed: string | null }>();

  let resolved = 0;
  let failed = 0;

  // Resolve embed-style highlights
  for (const row of embedRows) {
    const embedId = extractEmbedId(row.video_embed);
    if (!embedId) { failed++; continue; }

    // Check KV cache first
    let video = null;
    if (cache) {
      const cached = await cache.get(`scorebat:${embedId}`, 'json') as { embedUrl: string; watchUrl: string } | null;
      if (cached) {
        video = { embedUrl: cached.embedUrl, watchUrl: cached.watchUrl };
      }
    }

    if (!video) {
      try {
        video = await resolveVideo(embedId);
      } catch {
        failed++;
        continue;
      }
    }

    if (!video) { failed++; continue; }

    try {
      const embedHtml = buildEmbed(video.embedUrl) ??
        `<iframe src="${video.embedUrl}" width="100%" height="100%" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
      await db.prepare(
        `UPDATE highlights SET video_embed = ?, video_embed_fallback = ?, video_url = ? WHERE id = ?`,
      ).bind(embedHtml, row.video_embed, video.watchUrl, row.id).run();

      // Warm KV cache
      if (cache) {
        await cache.put(`scorebat:${embedId}`, JSON.stringify({ embedUrl: video.embedUrl, watchUrl: video.watchUrl, service: 'scorebat' }), { expirationTtl: SCOREBAT_CACHE_TTL });
      }

      resolved++;
    } catch {
      failed++;
    }
  }

  // Resolve match-page-style highlights
  for (const row of matchPageRows) {
    const slugs = extractMatchSlugs(row.video_url);
    if (!slugs) { failed++; continue; }

    const cacheKey = `scorebat-match:${slugs[0]}:${slugs[1]}`;

    // Check KV cache first
    let ytResult: { embedUrl: string; watchUrl: string } | null = null;
    if (cache) {
      const cached = await cache.get(cacheKey, 'json') as { embedUrl: string; watchUrl: string } | null;
      if (cached) ytResult = cached;
    }

    if (!ytResult) {
      try {
        const videos = await resolveMatchPage(row.video_url);
        const yt = videos.find(v => v.serviceCode === 'bt');
        if (yt) {
          ytResult = {
            embedUrl: `https://www.youtube.com/embed/${yt.sourceId}?rel=0&modestbranding=1&playsinline=1&showinfo=0&iv_load_policy=3&disablekb=1&autoplay=1&mute=1`,
            watchUrl: `https://www.youtube.com/watch?v=${yt.sourceId}`,
          };
        }
      } catch {
        failed++;
        continue;
      }
    }

    if (!ytResult) { failed++; continue; }

    try {
      const embedHtml = buildEmbed(ytResult.embedUrl);
      if (!embedHtml) { failed++; continue; }

      await db.prepare(
        `UPDATE highlights SET video_embed = ?, video_embed_fallback = ?, video_url = ? WHERE id = ?`,
      ).bind(embedHtml, row.video_embed ?? row.video_url, ytResult.watchUrl, row.id).run();

      // Warm KV cache
      if (cache) {
        await cache.put(cacheKey, JSON.stringify({ ...ytResult, service: 'YouTube' }), { expirationTtl: SCOREBAT_CACHE_TTL });
      }

      resolved++;
    } catch {
      failed++;
    }
  }

  return { resolved, failed };
}

export default {
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    // Phase 1a: Backfill Reddit v.redd.it URLs → HLS (one-time convergence, runs hourly until done)
    const redditResult = await backfillRedditHls(env.DB);

    // Phase 1b: Resolve any unresolved ScoreBat embeds (runs every hour)
    const sbResult = await resolveUnresolvedScorebat(env.DB, env.CACHE);

    // If anything was resolved/updated, nuke the feed cache so users get fresh data immediately
    if ((sbResult.resolved > 0 || redditResult.updated > 0) && env.CACHE) {
      let cursor: string | undefined;
      do {
        const list = await env.CACHE.list({ prefix: 'feed:', cursor });
        await Promise.all(list.keys.map(k => env.CACHE!.delete(k.name)));
        cursor = list.list_complete ? undefined : list.cursor;
      } while (cursor);
    }

    // Phase 2: Check liveness of existing highlights (daily only — too slow for hourly)
    const isDaily = controller.cron === '0 6 * * *';
    if (!isDaily) return;
    let offset = 0;
    let totalChecked = 0;
    let totalMarkedDead = 0;

    while (true) {
      // Fetch a batch of highlights that aren't already marked dead and have some video reference
      const { results } = await env.DB.prepare(`
        SELECT id, video_url, video_embed, source
        FROM highlights
        WHERE video_dead = 0
          AND (video_url IS NOT NULL OR video_embed IS NOT NULL)
        ORDER BY published_at DESC
        LIMIT ?
        OFFSET ?
      `)
        .bind(BATCH_SIZE, offset)
        .all<HighlightRow>();

      if (results.length === 0) break;

      const deadIds: string[] = [];

      // Check liveness in parallel within each batch
      const checks = results.map(async (row) => {
        const alive = await isVideoAlive(row, env.YOUTUBE_API_KEY);
        if (!alive) {
          deadIds.push(row.id);
        }
      });

      await Promise.all(checks);

      // Mark dead videos
      if (deadIds.length > 0) {
        const placeholders = deadIds.map(() => '?').join(',');
        await env.DB.prepare(
          `UPDATE highlights SET video_dead = 1 WHERE id IN (${placeholders})`,
        )
          .bind(...deadIds)
          .run();
        totalMarkedDead += deadIds.length;
      }

      totalChecked += results.length;
      offset += results.length - deadIds.length;

      // Workers have a 30s CPU time limit on cron — bail if we've checked a lot
      // The remaining will be caught on the next daily run
      if (totalChecked >= 500) break;
    }

  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return Response.json({ status: 'ok' });
    }

    // Collector requests check only recent plays. Legacy sources run on their own schedule.
    if (url.hostname === 'highlight-cleaner' && url.pathname === '/plays' && request.method === 'POST') {
      const { results } = await env.DB.prepare(`
        SELECT id, source, video_url, video_embed FROM highlights
        WHERE content_type = 'play' AND video_dead = 0 AND published_at >= date('now', '-30 days')
        ORDER BY fetched_at DESC LIMIT 200
      `).all<HighlightRow>();
      let dead = 0;
      for (let i = 0; i < results.length; i += 8) {
        await Promise.all(results.slice(i, i + 8).map(async row => {
          if (!await isVideoAlive(row, env.YOUTUBE_API_KEY)) {
            const r = await env.DB.prepare('UPDATE highlights SET video_dead=1 WHERE id=? AND video_url=? AND video_dead=0')
              .bind(row.id, row.video_url).run();
            dead += r.meta.changes;
          }
        }));
      }
      const reddit = await backfillRedditHls(env.DB);
      return Response.json({ checked: results.length, dead, repaired: reddit.updated });
    }

    // Manual trigger endpoint — runs full cycle (resolution + liveness)
    if (url.pathname === '/run' && request.method === 'POST') {
      const ctx = { waitUntil: (p: Promise<unknown>) => p } as ExecutionContext;
      await this.scheduled!({ cron: '0 6 * * *' } as ScheduledController, env, ctx);
      return Response.json({ status: 'done' });
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  },
};
