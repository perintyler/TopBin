import puppeteer from '@cloudflare/puppeteer';

interface Env {
  BROWSER: Fetcher;
}

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const ALLOWED_HOSTS = [
  'www.fotmob.com',
  'fotmob.com',
  'api.sofascore.com',
  'www.sofascore.com',
  'fbref.com',
  'www.fbref.com',
  'www.espn.com',
  'espn.com',
  'site.api.espn.com',
];

function isAllowedUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return false;
    return ALLOWED_HOSTS.some(h => u.hostname === h);
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return Response.json({ status: 'ok' });
    }

    // POST /fetch-page-props { url: "https://www.fotmob.com/match/123" }
    if (url.pathname === '/fetch-page-props' && request.method === 'POST') {
      const body = await request.json<{ url: string }>();
      if (!body?.url) {
        return Response.json({ error: 'Missing url' }, { status: 400 });
      }
      if (!isAllowedUrl(body.url)) {
        return Response.json({ error: 'URL host not allowed' }, { status: 403 });
      }

      const browser = await puppeteer.launch(env.BROWSER);
      try {
        const page = await browser.newPage();
        await page.setUserAgent(UA);
        await page.goto(body.url, { waitUntil: 'domcontentloaded', timeout: 30000 });

        const pageProps = await page.evaluate(() => {
          const el = document.querySelector('script#__NEXT_DATA__');
          if (!el) return null;
          try {
            const data = JSON.parse(el.textContent || '{}');
            return data?.props?.pageProps ?? null;
          } catch {
            return null;
          }
        });

        if (!pageProps) {
          return Response.json({ error: 'No __NEXT_DATA__ pageProps found' }, { status: 404 });
        }

        return Response.json({ data: pageProps });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        return Response.json({ error: msg }, { status: 500 });
      } finally {
        await browser.close();
      }
    }

    // POST /fetch-json { url: "https://api.sofascore.com/..." }
    // JSON proxy via headless browser — bypasses IP-based blocking
    if (url.pathname === '/fetch-json' && request.method === 'POST') {
      const body = await request.json<{ url: string }>();
      if (!body?.url) {
        return Response.json({ error: 'Missing url' }, { status: 400 });
      }
      if (!isAllowedUrl(body.url)) {
        return Response.json({ error: 'URL host not allowed' }, { status: 403 });
      }

      const browser = await puppeteer.launch(env.BROWSER);
      try {
        const page = await browser.newPage();
        await page.setUserAgent(UA);

        const response = await page.goto(body.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        const text = await response?.text() ?? '';

        try {
          const data = JSON.parse(text);
          return Response.json({ data });
        } catch {
          return Response.json({ error: 'Response was not JSON', body: text.slice(0, 500) }, { status: 502 });
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        return Response.json({ error: msg }, { status: 500 });
      } finally {
        await browser.close();
      }
    }

    // POST /screenshot { html: "<svg>...</svg>", width: 1200, height: 630 }
    // Renders HTML content and returns a PNG screenshot
    if (url.pathname === '/screenshot' && request.method === 'POST') {
      const body = await request.json<{ html: string; width?: number; height?: number }>();
      if (!body?.html) {
        return Response.json({ error: 'Missing html' }, { status: 400 });
      }

      const width = body.width || 1200;
      const height = body.height || 630;

      const browser = await puppeteer.launch(env.BROWSER);
      try {
        const page = await browser.newPage();
        await page.setViewport({ width, height });
        await page.setContent(body.html, { waitUntil: 'load', timeout: 10000 });
        const screenshot = await page.screenshot({ type: 'png' });

        return new Response(new Uint8Array(screenshot), {
          headers: { 'Content-Type': 'image/png' },
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        return Response.json({ error: msg }, { status: 500 });
      } finally {
        await browser.close();
      }
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  },
};
