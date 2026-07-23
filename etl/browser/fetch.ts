// etl/browser/fetch.ts
// Fetches data via the browser-fetch service worker (headless browser proxy)

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchWithRetry(
  browserFetchService: Fetcher,
  endpoint: string,
  url: string,
  maxRetries = 3,
): Promise<Response> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await browserFetchService.fetch(`https://browser-fetch${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });

    if (res.ok) return res;

    const body = await res.json().catch(() => ({ error: res.statusText })) as { error?: string };
    const error = body.error ?? 'unknown';
    const is429 = error.includes('429') || error.includes('Rate limit');

    if (is429 && attempt < maxRetries) {
      const delay = 5000 * (attempt + 1); // 5s, 10s, 15s
      console.log(`[BrowserFetch] 429 on attempt ${attempt + 1}, retrying in ${delay}ms: ${url}`);
      await sleep(delay);
      continue;
    }

    throw new Error(`Browser fetch failed (${res.status}): ${error}`);
  }

  throw new Error('Unreachable');
}

export async function browserFetchPageProps<T>(
  browserFetchService: Fetcher,
  url: string,
): Promise<T> {
  const res = await fetchWithRetry(browserFetchService, '/fetch-page-props', url);
  const json = await res.json().catch(() => null) as { data?: T } | null;
  if (!json || !('data' in json)) {
    throw new Error(`Browser fetch returned unexpected shape for ${url}: ${JSON.stringify(json).slice(0, 200)}`);
  }
  return json.data as T;
}

export async function browserFetchJson<T>(
  browserFetchService: Fetcher,
  url: string,
): Promise<T> {
  const res = await fetchWithRetry(browserFetchService, '/fetch-json', url);
  const json = await res.json().catch(() => null) as { data?: T } | null;
  if (!json || !('data' in json)) {
    throw new Error(`Browser fetch returned unexpected shape for ${url}: ${JSON.stringify(json).slice(0, 200)}`);
  }
  return json.data as T;
}
