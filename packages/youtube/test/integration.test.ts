import { describe, it, expect } from 'vitest';
import { fetchRSSFeed } from '../src/rss/parser.js';

// 2026-03-18: YouTube RSS feeds returning 404/500 across ALL channels.
// Google docs still list the endpoint as supported (last updated Aug 2025)
// and different YouTube IPs return different errors, so this looks like a
// YouTube-side outage rather than a permanent shutdown. Re-enable when
// the feeds come back. Tracked in OL-c4e917.
describe.skip('integration', { timeout: 15_000 }, () => {
  it('fetches real Premier League RSS feed', async () => {
    const entries = await fetchRSSFeed('UCG5qGWdu8nIRZqJ_GgDwQ-w');
    expect(entries.length).toBeGreaterThan(0);
    expect(entries[0]).toHaveProperty('videoId');
    expect(entries[0]).toHaveProperty('title');
    expect(entries[0]).toHaveProperty('publishedAt');
    expect(entries[0].channelName).toMatch(/premier/i);
    console.log(`Got ${entries.length} videos from Premier League feed`);
    for (const e of entries.slice(0, 5)) {
      console.log(`  ${e.title} (${e.publishedAt})`);
    }
  });
});
