import { Hono } from 'hono';
import type { Env } from '../env';
import { logger } from '@topbin/observability';

const misc = new Hono<{ Bindings: Env; Variables: { authedUserId: number | null; authedEmail: string | null } }>();

declare const __BUILD_COMMIT__: string;
const buildCommit = typeof __BUILD_COMMIT__ !== 'undefined' ? __BUILD_COMMIT__ : 'dev';

// GET /api/health
misc.get('/api/health', async (c) => {
  return c.json({ status: 'ok', commit: buildCommit });
});

// GET /privacy
misc.get('/privacy', (c) => {
  return c.html(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Privacy Policy – Topbin</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 680px; margin: 60px auto; padding: 0 24px; color: #e2e8f0; background: #0f1117; line-height: 1.7; }
    h1 { font-size: 1.6rem; margin-bottom: 4px; }
    h2 { font-size: 1.05rem; margin-top: 2rem; color: #94a3b8; }
    p, li { color: #94a3b8; }
    a { color: #60a5fa; }
    .updated { font-size: 0.8rem; color: #64748b; margin-bottom: 2.5rem; }
  </style>
</head>
<body>
  <h1>Privacy Policy</h1>
  <p class="updated">Last updated: April 6, 2026</p>

  <p>Topbin ("we", "our", or "the app") is a football highlights feed. This policy explains what information we collect and how we use it.</p>

  <h2>Information we collect</h2>
  <p>When you sign in with Google, we receive your email address and use it to identify your account. We do not receive your name, profile photo, or any other Google account data unless you grant additional permissions.</p>

  <h2>How we use your information</h2>
  <ul>
    <li>To authenticate you and maintain your session</li>
    <li>To save your preferences (e.g. league filters)</li>
    <li>To track which highlights you have watched so we don't show them again</li>
  </ul>

  <h2>Data storage</h2>
  <p>Your data is stored in Cloudflare's infrastructure. We do not sell or share your personal information with third parties.</p>

  <h2>Session cookies</h2>
  <p>We set a single session cookie (<code>footlama_session</code>) to keep you signed in for up to 30 days. It is HttpOnly and Secure.</p>

  <h2>Contact</h2>
  <p>Questions? Email <a href="mailto:platypus@barry.rocks">platypus@barry.rocks</a>.</p>
</body>
</html>`);
});

// GET /api/me
misc.get('/api/me', async (c) => {
  const authedEmail = c.get('authedEmail');
  const authedUserId = c.get('authedUserId');
  if (!authedEmail || !authedUserId || !c.env.DB) return c.json({ error: 'Unauthorized' }, 401);

  const user = await c.env.DB.prepare('SELECT id, email, name, picture, developer, leagues FROM users WHERE id = ?').bind(authedUserId).first<Record<string, unknown>>();
  if (!user) return c.json({ error: 'Not found' }, 404);
  return c.json({
    ...user,
    leagues: typeof user.leagues === 'string' && user.leagues ? user.leagues.split(',') : [],
  });
});

// PATCH /api/me — update user preferences
misc.patch('/api/me', async (c) => {
  const authedUserId = c.get('authedUserId');
  if (!authedUserId || !c.env.DB) return c.json({ error: 'Unauthorized' }, 401);

  const body = await c.req.json() as { leagues?: unknown };
  const leagues = Array.isArray(body.leagues)
    ? (body.leagues as unknown[]).filter((l): l is string => typeof l === 'string' && /^[A-Z0-9]+$/.test(l)).slice(0, 50)
    : [];

  await c.env.DB.prepare('UPDATE users SET leagues = ? WHERE id = ?')
    .bind(leagues.length > 0 ? leagues.join(',') : null, authedUserId)
    .run();

  return c.json({ ok: true });
});

// GET /api/team-logos
misc.get('/api/team-logos', async (c) => {
  if (!c.env.ASSETS) return c.json({});
  const url = new URL(c.req.url);
  const assetUrl = new URL('/team-logos.json', url.origin);
  const res = await c.env.ASSETS.fetch(new Request(assetUrl.toString()));
  if (!res.ok) return c.json({});
  const logos = await res.json();
  return c.json(logos, { headers: { 'Cache-Control': 'public, max-age=86400' } });
});

// POST /api/track — analytics endpoint
misc.post('/api/track', async (c) => {
  const authedEmail = c.get('authedEmail');
  try {
    const body = await c.req.json() as { event?: string; [key: string]: unknown };
    const result = logger.info(body.event || 'unknown', { user: authedEmail || 'anon', ...body });
    if (result) c.executionCtx.waitUntil(result);
  } catch (err) {
    const result = logger.error('track_parse_failed', err);
    if (result) c.executionCtx.waitUntil(result);
  }
  return c.body(null, 204);
});

// POST /api/trigger-etl (Manual ETL trigger — now triggers Discovery workflow)
misc.post('/api/trigger-etl', async (c) => {
  const authedUserId = c.get('authedUserId');
  if (!authedUserId) return c.json({ error: 'Unauthorized' }, 401);
  if (!c.env.DISCOVERY_WORKFLOW) {
    logger.error('not_configured', { detail: 'DISCOVERY_WORKFLOW missing for /api/trigger-etl' });
    return c.json({ error: 'Discovery workflow not configured' }, 500);
  }

  const date = new Date().toISOString().split('T')[0];
  const workflowId = `discovery-manual-${date}-${Date.now()}`;

  try {
    await c.env.DISCOVERY_WORKFLOW.create({
      id: workflowId,
      params: { date },
    });

    return c.json({
      ok: true,
      workflowId,
      message: 'Discovery workflow triggered successfully',
    });
  } catch (error) {
    const etlErrResult = logger.error('etl_trigger_failed', error);
    if (etlErrResult) c.executionCtx.waitUntil(etlErrResult);
    const msg = error instanceof Error ? error.message : String(error);
    return c.json({ error: msg }, 500);
  }
});

// GET /api/og/:slug — dynamic OG share image (PNG via Browser Rendering)
misc.get('/api/og/:slug', async (c) => {
  if (!c.env.DB) return c.text('Not found', 404);
  const slug = c.req.param('slug');
  if (!slug) return c.text('Not found', 404);

  // Check KV cache first
  const cacheKey = `og:${slug}`;
  if (c.env.CACHE) {
    const cached = await c.env.CACHE.get(cacheKey, 'arrayBuffer');
    if (cached) {
      return new Response(cached, {
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=86400',
        },
      });
    }
  }

  const highlight = await c.env.DB.prepare(
    'SELECT home_team, away_team, home_score, away_score, thumbnail_url, league FROM highlights WHERE uuid = ? OR match_slug = ?'
  ).bind(slug, slug).first<{
    home_team: string; away_team: string; home_score: number | null; away_score: number | null;
    thumbnail_url: string | null; league: string | null;
  }>();

  if (!highlight) return c.text('Not found', 404);

  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const hasScore = highlight.home_score != null && highlight.away_score != null;
  const scoreText = hasScore ? `${highlight.home_score} – ${highlight.away_score}` : '';
  const teamsText = `${esc(highlight.home_team)}  vs  ${esc(highlight.away_team)}`;
  const leagueText = highlight.league ? esc(highlight.league).toUpperCase() : '';
  const thumbUrl = highlight.thumbnail_url ? esc(highlight.thumbnail_url) : '';

  // Build an HTML page that renders the OG card at 1200x630
  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@600;700;900&display=swap" rel="stylesheet">
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{width:1200px;height:630px;overflow:hidden;font-family:'Inter',sans-serif;background:#0a0a0b;color:#fff;position:relative}
.bg{position:absolute;inset:0;background:linear-gradient(135deg,#0a0a0b,#141420)}
.thumb{position:absolute;inset:0;object-fit:cover;opacity:0.35}
.overlay{position:absolute;inset:0;background:linear-gradient(135deg,rgba(10,10,11,0.7),rgba(20,20,32,0.65))}
.content{position:absolute;bottom:80px;left:60px;right:60px}
.league{display:inline-block;padding:6px 16px;border-radius:18px;font-size:15px;font-weight:700;letter-spacing:3px;background:rgba(0,0,0,0.55);color:#60a5fa;border:1px solid rgba(96,165,250,0.3);margin-bottom:20px}
.score{font-size:140px;font-weight:900;line-height:1;letter-spacing:-3px;background:linear-gradient(135deg,#fff 0%,#93b8fc 60%,#c4b5fd 100%);-webkit-background-clip:text;-webkit-text-fill-color:transparent;margin-bottom:12px}
.score .dash{-webkit-text-fill-color:rgba(148,163,184,0.35);font-weight:200;font-size:100px;margin:0 8px}
.teams{font-size:36px;font-weight:600;opacity:0.9;margin-bottom:0}
.teams .vs{opacity:0.4;font-weight:400;font-size:28px;margin:0 8px}
.label{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font-size:22px;font-weight:700;letter-spacing:8px;text-transform:uppercase;color:rgba(255,255,255,0.9);z-index:10}
.brand{position:absolute;bottom:30px;left:60px;font-size:22px;font-weight:700;letter-spacing:1px;background:linear-gradient(135deg,#60a5fa,#8b5cf6,#60d5f5);-webkit-background-clip:text;-webkit-text-fill-color:transparent}
</style></head><body>
<div class="bg"></div>
${thumbUrl ? `<img class="thumb" src="${thumbUrl}" />` : ''}
<div class="overlay"></div>
<div class="label">highlight</div>
<div class="content">
${leagueText ? `<div class="league">${leagueText}</div>` : ''}
${hasScore ? `<div class="score">${highlight.home_score}<span class="dash">&ndash;</span>${highlight.away_score}</div>` : ''}
<div class="teams">${esc(highlight.home_team)} <span class="vs">vs</span> ${esc(highlight.away_team)}</div>
</div>
<div class="brand">topbin</div>
</body></html>`;

  // If BROWSER_FETCH is available, screenshot the HTML to PNG
  if (c.env.BROWSER_FETCH) {
    try {
      const screenshotRes = await c.env.BROWSER_FETCH.fetch('https://browser-fetch/screenshot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ html, width: 1200, height: 630 }),
      });

      if (screenshotRes.ok) {
        const png = await screenshotRes.arrayBuffer();

        // Cache in KV for 7 days
        if (c.env.CACHE) {
          c.executionCtx.waitUntil(
            c.env.CACHE.put(cacheKey, png, { expirationTtl: 604800 })
          );
        }

        return new Response(png, {
          headers: {
            'Content-Type': 'image/png',
            'Cache-Control': 'public, max-age=86400',
          },
        });
      }

      logger.error('og_screenshot_failed', { status: screenshotRes.status });
    } catch (err) {
      logger.error('og_screenshot_error', err);
    }
  }

  // Fallback: redirect to the raw thumbnail
  if (highlight.thumbnail_url) {
    return c.redirect(highlight.thumbnail_url, 302);
  }

  // Last resort: return the rendered HTML card directly as an SVG-wrapped image
  // Crawlers that support data URIs will at least see something
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<rect width="1200" height="630" fill="#0a0a0b"/>
<text x="60" y="480" font-family="sans-serif" font-size="120" font-weight="900" fill="#93b8fc">${hasScore ? `${highlight.home_score} – ${highlight.away_score}` : ''}</text>
<text x="60" y="540" font-family="sans-serif" font-size="36" font-weight="600" fill="#e2e8f0">${esc(highlight.home_team)}  vs  ${esc(highlight.away_team)}</text>
${leagueText ? `<text x="60" y="400" font-family="sans-serif" font-size="15" font-weight="700" letter-spacing="3" fill="#60a5fa">${leagueText}</text>` : ''}
<text x="60" y="600" font-family="sans-serif" font-size="22" font-weight="700" fill="#8b5cf6">topbin</text>
</svg>`;

  return new Response(svg, {
    headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=3600' },
  });
});

// GET /h/:slug — short link redirect (/h/:slug -> /highlights/:slug)
misc.get('/h/:slug', async (c) => {
  if (!c.env.DB) return c.text('Not found', 404);
  const slug = c.req.param('slug');
  if (slug) {
    const row = await c.env.DB.prepare(
      'SELECT uuid FROM highlights WHERE uuid = ? OR match_slug = ?'
    ).bind(slug, slug).first<{ uuid: string }>();
    if (row) {
      const url = new URL(c.req.url);
      return c.redirect(`${url.origin}/highlights/${row.uuid}`, 302);
    }
  }
  return c.text('Not found', 404);
});

export default misc;
