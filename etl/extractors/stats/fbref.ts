// etl/extractors/stats/fbref.ts
// Extract stats from FBref using @topbin/fbref HTML parser

import type { ExtractorResult, StatsExtractor } from '../types';
import { namesMatch } from '@topbin/matching';
import { parseFbrefMatchReport } from '@topbin/fbref';

const FBREF_BASE = 'https://fbref.com';
const DELAY_MS = 4000; // FBref rate-limits aggressively
let lastRequestTime = 0;

async function fbrefFetch(url: string): Promise<string | null> {
  const now = Date.now();
  const elapsed = now - lastRequestTime;
  if (elapsed < DELAY_MS) {
    await new Promise(r => setTimeout(r, DELAY_MS - elapsed));
  }
  lastRequestTime = Date.now();

  const res = await fetch(url, {
    headers: {
      'User-Agent': 'FootLama/1.0 (match stats aggregator)',
      'Accept': 'text/html',
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    console.warn(`[FBrefExtractor] ${res.status} for ${url}`);
    return null;
  }

  return res.text();
}

export class FBrefExtractor implements StatsExtractor {
  async extract(
    matchKey: string,
    match: { homeTeam: string; awayTeam: string; utcDate: string; competitionCode: string; homeScore?: number; awayScore?: number },
  ): Promise<ExtractorResult<unknown>> {
    // FBref doesn't have a predictable match URL from just team names,
    // so we search via their match schedule pages
    const date = match.utcDate.split('T')[0];
    const scheduleUrl = `${FBREF_BASE}/en/matches/${date}`;

    const html = await fbrefFetch(scheduleUrl);
    if (!html) {
      return { data: [], raw: null, source: 'fbref', extractedAt: new Date().toISOString() };
    }

    // Find match link on the schedule page
    const matchUrl = findMatchLink(html, match.homeTeam, match.awayTeam);
    if (!matchUrl) {
      console.log(`[FBref] No match link found for "${match.homeTeam} vs ${match.awayTeam}" on ${date}`);
      return { data: [], raw: null, source: 'fbref', extractedAt: new Date().toISOString() };
    }

    const reportHtml = await fbrefFetch(`${FBREF_BASE}${matchUrl}`);
    if (!reportHtml) {
      return { data: [], raw: null, source: 'fbref', extractedAt: new Date().toISOString() };
    }

    const parsed = parseFbrefMatchReport(reportHtml);
    if (!parsed) {
      return { data: [], raw: null, source: 'fbref', extractedAt: new Date().toISOString() };
    }

    return {
      data: [{ matchKey, parsed }],
      raw: parsed,
      source: 'fbref',
      extractedAt: new Date().toISOString(),
    };
  }
}

function findMatchLink(scheduleHtml: string, homeTeam: string, awayTeam: string): string | null {
  // FBref schedule page has rows with team links and a "Match Report" link
  // Pattern: <a href="/en/matches/HASH/TeamA-TeamB-...">Match Report</a>
  const matchLinks = [...scheduleHtml.matchAll(/<a[^>]*href="(\/en\/matches\/[a-f0-9]+\/[^"]+)"[^>]*>Match Report<\/a>/gi)];

  for (const link of matchLinks) {
    const href = link[1];
    // Check surrounding context for team names
    const idx = scheduleHtml.indexOf(href);
    const context = scheduleHtml.slice(Math.max(0, idx - 500), idx + 200);

    // Look for both team names in the context
    const hasHome = namesMatch(homeTeam, extractTeamFromContext(context, 'home'));
    const hasAway = namesMatch(awayTeam, extractTeamFromContext(context, 'away'));

    if (hasHome && hasAway) return href;

    // Fallback: check if team names appear in the URL slug
    const slug = href.toLowerCase();
    const homeSlug = homeTeam.toLowerCase().replace(/\s+/g, '-');
    const awaySlug = awayTeam.toLowerCase().replace(/\s+/g, '-');
    if (slug.includes(homeSlug) && slug.includes(awaySlug)) return href;
  }

  return null;
}

function extractTeamFromContext(context: string, side: 'home' | 'away'): string {
  // FBref schedule rows have team links: <td ...><a href="/en/squads/...">Team Name</a></td>
  const teamLinks = [...context.matchAll(/<a[^>]*href="\/en\/squads\/[^"]*"[^>]*>([^<]+)<\/a>/g)];
  if (side === 'home' && teamLinks.length >= 1) return teamLinks[0][1].trim();
  if (side === 'away' && teamLinks.length >= 2) return teamLinks[1][1].trim();
  return '';
}
