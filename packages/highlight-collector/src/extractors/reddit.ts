// Reddit highlight extractor — fetches from multiple football subreddits

import type { Match, Highlight, ExtractorResult, HighlightExtractor } from '../types';
import { namesMatch } from '@topbin/matching';

/** Resolve streamff/streamin share URLs to a direct CDN MP4. Pure transform, no network. */
function resolveStreamff(url: string): string | null {
  const m = url.match(/(?:streamff\.(?:link|com)|streamin\.link)\/v\/([a-zA-Z0-9]+)/);
  return m ? `https://cdn.streamff.one/${m[1]}.mp4` : null;
}

/** Resolve a Streamain watch URL to its direct CDN MP4 by scraping the embed page. */
async function resolveStreamain(url: string): Promise<string | null> {
  const m = url.match(/streamain\.com\/(?:en\/)?([a-zA-Z0-9]+)\/watch/);
  if (!m) return null;
  try {
    const resp = await fetch(`https://streamain.com/embed/${m[1]}`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return null;
    const html = await resp.text();
    const cdnMatch = html.match(/https?:\/\/cdn\.streamain\.com\/[^"'\s]+\.mp4/);
    return cdnMatch ? cdnMatch[0] : null;
  } catch {
    return null;
  }
}

/** Convert a v.redd.it URL to its HLS playlist URL.
 *  HLS works on all platforms: native on iOS Safari, hls.js on desktop/Android.
 *  DASH (DASHPlaylist.mpd) is avoided because it requires MSE which is broken on iOS < 17. */
function resolveRedditHls(url: string): string | null {
  const m = url.match(/v\.redd\.it\/([a-zA-Z0-9]+)/);
  return m ? `https://v.redd.it/${m[1]}/HLSPlaylist.m3u8` : null;
}

/** Try to resolve a Reddit video URL to a playable URL at ingest time.
 *  Returns the resolved URL, or the original if resolution isn't applicable/fails. */
async function resolveVideoUrl(url: string): Promise<string> {
  const streamff = resolveStreamff(url);
  if (streamff) return streamff;

  if (/streamain\.com\/.*\/watch/i.test(url)) {
    const resolved = await resolveStreamain(url);
    if (resolved) return resolved;
  }

  // Convert v.redd.it to HLS — works on iOS Safari natively + hls.js everywhere else
  const hls = resolveRedditHls(url);
  if (hls) return hls;

  return url;
}

const SUBREDDIT_URLS = [
  'https://www.reddit.com/r/soccer/new.json?limit=100',
  'https://www.reddit.com/r/footballhighlights/new.json?limit=100',
  'https://www.reddit.com/r/PremierLeague/new.json?limit=100',
  'https://www.reddit.com/r/LaLiga/new.json?limit=100',
  'https://www.reddit.com/r/Bundesliga/new.json?limit=100',
  'https://www.reddit.com/r/SerieA/new.json?limit=100',
  'https://www.reddit.com/r/Ligue1/new.json?limit=100',
  'https://www.reddit.com/r/ChampionsLeague/new.json?limit=100',
  'https://www.reddit.com/r/MLS/new.json?limit=100',
];

interface RedditPost {
  data: {
    id: string;
    title: string;
    url: string;
    created_utc: number;
    link_flair_text: string | null;
  };
}

interface RedditListing {
  data: { children: RedditPost[] };
}

export class RedditExtractor implements HighlightExtractor {
  async extract(matches: Match[]): Promise<ExtractorResult<Highlight>> {
    const results = await Promise.allSettled(
      SUBREDDIT_URLS.map((url) => this.fetchSubreddit(url)),
    );

    const allPosts: RedditPost[] = [];
    const rawListings: (RedditListing | null)[] = [];

    for (const result of results) {
      if (result.status === 'fulfilled') {
        rawListings.push(result.value.raw);
        allPosts.push(...result.value.posts);
      } else {
        rawListings.push(null);
        console.error('[RedditExtractor] Subreddit fetch failed:', result.reason);
      }
    }

    // Deduplicate posts by Reddit post id (cross-posts share content but have unique ids,
    // so also deduplicate by video_url to catch reposts of the same link)
    const seenIds = new Set<string>();
    const seenUrls = new Set<string>();
    const uniquePosts: RedditPost[] = [];
    for (const post of allPosts) {
      if (seenIds.has(post.data.id) || seenUrls.has(post.data.url)) continue;
      seenIds.add(post.data.id);
      seenUrls.add(post.data.url);
      uniquePosts.push(post);
    }

    const highlightPosts = uniquePosts.filter((p) => this.isHighlightPost(p));

    const rawHighlights: Highlight[] = [];
    for (const post of highlightPosts) {
      const parsed = this.parseRedditTitle(post.data.title);
      if (!parsed.home || !parsed.away) continue;

      const matchedMatch = this.findMatchingMatch(matches, parsed.home, parsed.away);

      rawHighlights.push({
        source: 'reddit',
        title: post.data.title,
        home_team: parsed.home,
        away_team: parsed.away,
        home_score: parsed.score?.h,
        away_score: parsed.score?.a,
        video_url: post.data.url,
        match_key: matchedMatch?.match_key,
        published_at: new Date(post.data.created_utc * 1000).toISOString(),
      });
    }

    // Resolve Streamff/Streamain URLs to direct CDN MP4s at ingest time so the
    // frontend can play them immediately without a client-side resolution round-trip.
    const highlights = await Promise.all(
      rawHighlights.map(async (h) => ({
        ...h,
        video_url: h.video_url ? await resolveVideoUrl(h.video_url) : h.video_url,
      })),
    );

    return {
      data: highlights,
      raw: rawListings,
      source: 'reddit',
      extractedAt: new Date().toISOString(),
    };
  }

  private async fetchSubreddit(url: string): Promise<{ posts: RedditPost[]; raw: RedditListing }> {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'FootLama/1.0' },
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      throw new Error(`Reddit API error for ${url}: ${res.status}`);
    }

    const rawData = (await res.json()) as RedditListing;
    return { posts: rawData.data?.children || [], raw: rawData };
  }

  private isHighlightPost(post: RedditPost): boolean {
    const flair = post.data.link_flair_text?.toLowerCase() || '';
    const title = post.data.title.toLowerCase();
    return (
      flair.includes('media') ||
      flair.includes('highlight') ||
      title.includes('goal') ||
      title.includes('highlight') ||
      title.includes('[goal]')
    );
  }

  private parseRedditTitle(title: string): {
    home: string;
    away: string;
    score?: { h: number; a: number };
    league?: string;
  } {
    const leagueMatch = title.match(/\(([^)]+)\)\s*$/) || title.match(/\|\s*([^|]+?)\s*$/);
    const league = leagueMatch?.[1] || '';

    let cleaned = title
      .replace(/\(([^)]+)\)\s*$/, '')
      .replace(/\|\s*([^|]+?)\s*$/, '')
      .trim();

    const scoreMatch = cleaned.match(
      /^(.+?)\s+\[?(\d+)\]?\s*[-–]\s*\[?(\d+)\]?\s+(.+?)(?:\s*[-–]\s*.+)?$/
    );
    if (scoreMatch) {
      return {
        home: scoreMatch[1].replace(/\[.*?\]/g, '').trim(),
        away: scoreMatch[4].replace(/\[.*?\]/g, '').trim(),
        score: { h: parseInt(scoreMatch[2]), a: parseInt(scoreMatch[3]) },
        league,
      };
    }

    const vsMatch = cleaned.match(/^(.+?)\s+(?:vs?\.?|versus)\s+(.+?)(?:\s*[-–]|$)/i);
    if (vsMatch) {
      return { home: vsMatch[1].trim(), away: vsMatch[2].trim(), league };
    }

    return { home: '', away: '', league };
  }

  private findMatchingMatch(matches: Match[], homeTeam: string, awayTeam: string): Match | null {
    // Try exact home/away match first (highlights often swap home/away)
    for (const match of matches) {
      if (
        (namesMatch(match.home_team, homeTeam) && namesMatch(match.away_team, awayTeam)) ||
        (namesMatch(match.home_team, awayTeam) && namesMatch(match.away_team, homeTeam))
      ) {
        return match;
      }
    }
    return null;
  }
}
