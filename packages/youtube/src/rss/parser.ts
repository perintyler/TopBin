/**
 * Lightweight YouTube Atom RSS feed parser using regex.
 * No XML library needed — the feed format is stable and well-defined.
 *
 * Feed URL: https://www.youtube.com/feeds/videos.xml?channel_id=CHANNEL_ID
 */

export interface RSSVideoEntry {
  videoId: string;
  title: string;
  channelName: string;
  channelId: string;
  publishedAt: string;
  thumbnailUrl?: string;
  link?: string;
  isShort?: boolean;
}

function extractTag(xml: string, tag: string): string {
  const match = xml.match(new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`));
  return match?.[1] ?? '';
}

function extractAttr(xml: string, tag: string, attr: string): string {
  const match = xml.match(new RegExp(`<${tag}[^>]*${attr}="([^"]*)"`, 's'));
  return match?.[1] ?? '';
}

/** Parse a YouTube Atom RSS feed XML string into video entries */
export function parseRSSFeed(xml: string, channelId: string): RSSVideoEntry[] {
  const channelName = extractTag(xml, 'name');
  const entries: RSSVideoEntry[] = [];

  // Split on <entry> tags
  const parts = xml.split('<entry>');
  // First part is the feed header, skip it
  for (let i = 1; i < parts.length; i++) {
    const entry = parts[i];
    const videoId = extractTag(entry, 'yt:videoId');
    const title = decodeXmlEntities(extractTag(entry, 'title'));
    const publishedAt = extractTag(entry, 'published');
    const thumbnailUrl = extractAttr(entry, 'media:thumbnail', 'url');
    const link = extractAttr(entry, 'link', 'href');
    const isShort = link.includes('/shorts/');

    if (videoId && title) {
      entries.push({
        videoId,
        title,
        channelName,
        channelId,
        publishedAt,
        thumbnailUrl,
        ...(link ? { link, isShort } : {}),
      });
    }
  }

  return entries;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

/** Fetch and parse an RSS feed for a channel */
export async function fetchRSSFeed(
  channelId: string,
  fetchFn: typeof fetch = fetch,
): Promise<RSSVideoEntry[]> {
  const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
  const res = await fetchFn(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) {
    throw new Error(`RSS fetch failed for ${channelId}: ${res.status}`);
  }
  const xml = await res.text();
  return parseRSSFeed(xml, channelId);
}

/** Fetch RSS feeds for multiple channels in parallel */
export async function fetchAllFeeds(
  channelIds: string[],
  fetchFn: typeof fetch = fetch,
): Promise<{ entries: RSSVideoEntry[]; errors: string[] }> {
  const results = await Promise.allSettled(
    channelIds.map(id => fetchRSSFeed(id, fetchFn)),
  );

  const entries: RSSVideoEntry[] = [];
  const errors: string[] = [];

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (r.status === 'fulfilled') {
      entries.push(...r.value);
    } else {
      errors.push(`${channelIds[i]}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`);
    }
  }

  // Deduplicate by videoId (same video might appear from multiple channels)
  const seen = new Set<string>();
  const deduped = entries.filter(e => {
    if (seen.has(e.videoId)) return false;
    seen.add(e.videoId);
    return true;
  });

  return { entries: deduped, errors };
}
