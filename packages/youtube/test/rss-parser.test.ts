import { describe, it, expect } from 'vitest';
import { parseRSSFeed } from '../src/rss/parser.js';

const SAMPLE_FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
  <title>Premier League</title>
  <author><name>Premier League</name></author>
  <entry>
    <yt:videoId>abc123def45</yt:videoId>
    <title>Arsenal vs Chelsea | HIGHLIGHTS | Premier League 2025/26</title>
    <published>2026-03-09T18:00:00+00:00</published>
    <media:group>
      <media:thumbnail url="https://i.ytimg.com/vi/abc123def45/hqdefault.jpg" width="480" height="360"/>
    </media:group>
  </entry>
  <entry>
    <yt:videoId>xyz789ghi01</yt:videoId>
    <title>Man City 3-1 Liverpool | All Goals &amp; Extended Highlights</title>
    <published>2026-03-08T20:30:00+00:00</published>
    <media:group>
      <media:thumbnail url="https://i.ytimg.com/vi/xyz789ghi01/hqdefault.jpg" width="480" height="360"/>
    </media:group>
  </entry>
</feed>`;

describe('parseRSSFeed', () => {
  it('parses video entries from Atom XML', () => {
    const entries = parseRSSFeed(SAMPLE_FEED, 'UCG5qGWdu8nIRZqJ_GgDwQ-w');
    expect(entries).toHaveLength(2);

    expect(entries[0]).toEqual({
      videoId: 'abc123def45',
      title: 'Arsenal vs Chelsea | HIGHLIGHTS | Premier League 2025/26',
      channelName: 'Premier League',
      channelId: 'UCG5qGWdu8nIRZqJ_GgDwQ-w',
      publishedAt: '2026-03-09T18:00:00+00:00',
      thumbnailUrl: 'https://i.ytimg.com/vi/abc123def45/hqdefault.jpg',
    });
  });

  it('decodes XML entities in titles', () => {
    const entries = parseRSSFeed(SAMPLE_FEED, 'test');
    expect(entries[1].title).toBe('Man City 3-1 Liverpool | All Goals & Extended Highlights');
  });

  it('handles empty feed', () => {
    const xml = `<?xml version="1.0"?><feed><title>Empty</title><author><name>Test</name></author></feed>`;
    expect(parseRSSFeed(xml, 'test')).toEqual([]);
  });
});
