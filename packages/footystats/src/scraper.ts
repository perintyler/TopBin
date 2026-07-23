// @topbin/footystats — Footystats HTML scraper (browser-based)
//
// DISABLED by default (ENABLE_FOOTYSTATS_SCRAPING=false). Requires a headless
// browser (Playwright) to navigate footystats.org match pages and parse the HTML.
// Cloudflare bot protection frequently blocks automated requests, making this
// unreliable without manual cookie setup.

import { getBrowser } from '@topbin/twitter';
import { insertFootystatsRaw, markFootystatsProcessed } from '@topbin/db';
import { parseFootystatsMatch } from './parser.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MatchEvent = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MatchStats = any;

/** Minimal repository interface for the footystats scraper. */
export interface FootystatsScraperRepository {
  getMatchesMissingStatsWithComp(limit: number): Promise<Array<{
    id: string;
    homeTeam: string;
    awayTeam: string;
    competitionCode: string;
    homeScore?: number;
    awayScore?: number;
  }>>;
  findRecentMatchByTeams(
    homeTeam: string,
    awayTeam: string,
    days: number,
    homeScore: number,
    awayScore: number,
  ): Promise<{
    id: string;
    events: MatchEvent[];
    statistics: MatchStats;
  } | null>;
  updateMatchStats(
    matchId: string,
    events: MatchEvent[],
    statistics: MatchStats,
  ): Promise<void>;
}

const LEAGUE_SLUGS: Record<string, string> = {
  PL: 'england/premier-league',
  SA: 'italy/serie-a',
  PD: 'spain/la-liga',
  FL1: 'france/ligue-1',
  BL1: 'germany/bundesliga',
  BL2: 'germany/2-bundesliga',
  DED: 'netherlands/eredivisie',
  CL: 'champions-league',
  PPL: 'portugal/primeira-liga',
  EL: 'europa-league',
  UECL: 'europa-conference-league',
  ELC: 'england/championship',
  EL1: 'england/league-one',
  TSL: 'turkey/super-lig',
  EPL: 'poland/ekstraklasa',
  SPL: 'saudi-arabia/saudi-pro-league',
  MLS: 'usa/major-league-soccer',
  ASL: 'argentina/liga-profesional',
  CLI: 'copa-libertadores',
  JJL: 'japan/j1-league',
  ZAP: 'south-africa/premier-soccer-league',
};

const DELAY_MS = 5000;
const MAX_PER_RUN = 20;

function teamSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/&/g, 'and')
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') + '-fc'
  );
}

function buildH2HUrl(homeTeam: string, awayTeam: string, leagueSlug: string): string {
  const home = teamSlug(homeTeam);
  const away = teamSlug(awayTeam);
  return `https://footystats.org/${leagueSlug}/h2h/${home}-vs-${away}-h2h-stats`;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function scrapeFootystatsForMissingMatches(
  repository: FootystatsScraperRepository,
): Promise<{ scraped: number; enriched: number }> {
  const missing = await repository.getMatchesMissingStatsWithComp(MAX_PER_RUN);
  if (missing.length === 0) {
    return { scraped: 0, enriched: 0 };
  }

  let scraped = 0;
  let enriched = 0;

  let browser;
  try {
    browser = await getBrowser();
  } catch {
    return { scraped: 0, enriched: 0 };
  }

  const context = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();

  try {
    for (const match of missing) {
      const leagueSlug = LEAGUE_SLUGS[match.competitionCode];
      if (!leagueSlug) {
        continue;
      }

      const url = buildH2HUrl(match.homeTeam, match.awayTeam, leagueSlug);

      try {
        await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
        await sleep(2000);

        const pageText = await page.evaluate(() => document.body.innerText);

        if (!pageText.includes('Final Results')) {
          await sleep(DELAY_MS);
          continue;
        }

        // Store raw for debugging
        const rawId = insertFootystatsRaw({
          url,
          matchId: match.id,
          pageType: 'match',
          leagueSlug,
          homeTeam: match.homeTeam,
          awayTeam: match.awayTeam,
          content: pageText,
        });
        scraped++;

        // Parse and enrich inline
        const parsed = parseFootystatsMatch(pageText);
        if (!parsed) {
          markFootystatsProcessed(rawId);
          await sleep(DELAY_MS);
          continue;
        }

        // Find matching DB entry using score for accuracy
        const dbMatch = await repository.findRecentMatchByTeams(
          parsed.homeTeam,
          parsed.awayTeam,
          14,
          parsed.homeScore,
          parsed.awayScore,
        );
        if (dbMatch) {
          const hasEvents = dbMatch.events && dbMatch.events.length > 0;
          const hasStats =
            dbMatch.statistics && Object.keys(dbMatch.statistics as Record<string, unknown>).length > 0;

          if (!hasEvents || !hasStats) {
            await repository.updateMatchStats(dbMatch.id, parsed.events, parsed.statistics);
            enriched++;
          }
        }

        markFootystatsProcessed(rawId);
      } catch {
        // continue to next match
      }

      await sleep(DELAY_MS);
    }
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }

  return { scraped, enriched };
}
