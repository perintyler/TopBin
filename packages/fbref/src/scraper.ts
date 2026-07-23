// @topbin/fbref — FBref schedule + match report scraper (browser-based)

import { getBrowser } from '@topbin/twitter';
import { insertFbrefRaw, getFbrefScheduleCache } from '@topbin/db';
import { parseFbrefMatchReport } from './index.js';
import { namesMatch as fuzzyTeamMatch } from '@topbin/matching';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MatchEvent = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MatchStats = any;

/** Minimal repository interface for the FBref scraper. */
export interface FbrefRepository {
  getMatchesMissingStatsWithComp(limit: number): Promise<Array<{
    id: string;
    homeTeam: string;
    awayTeam: string;
    competitionCode: string;
    utcDate: string;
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

export interface FbrefScraperOptions {
  maxPerRun?: number;
  delayMs?: number;
}

// Competition code -> FBref competition ID
const FBREF_COMP_IDS: Record<string, number> = {
  PL: 9,
  PD: 12,
  SA: 11,
  BL1: 20,
  BL2: 33,
  FL1: 13,
  CL: 8,
  EL: 19,
  UECL: 882,
  DED: 23,
  PPL: 32,
  ELC: 10,
  EL1: 15,
  TSL: 26,
  EPL: 36,
  CFL: 66,
  SPL: 70,
  MLS: 22,
  ASL: 21,
  CLI: 14,
  JJL: 25,
};

// FBref competition ID -> URL slug
const FBREF_COMP_SLUGS: Record<number, string> = {
  9: 'Premier-League',
  12: 'La-Liga',
  11: 'Serie-A',
  20: 'Bundesliga',
  33: '2-Bundesliga',
  13: 'Ligue-1',
  8: 'Champions-League',
  19: 'Europa-League',
  882: 'Conference-League',
  23: 'Eredivisie',
  32: 'Primeira-Liga',
  10: 'Championship',
  15: 'League-One',
  26: 'Super-Lig',
  36: 'Ekstraklasa',
  66: 'Czech-First-League',
  70: 'Saudi-Pro-League',
  22: 'Major-League-Soccer',
  21: 'Primera-Division',
  14: 'Copa-Libertadores',
  25: 'J1-League',
};

const DEFAULT_DELAY_MS = 5000;
const DEFAULT_MAX_PER_RUN = 15;

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function buildScheduleUrl(compId: number, season: string): string {
  const slug = FBREF_COMP_SLUGS[compId] || 'Unknown';
  return `https://fbref.com/en/comps/${compId}/${season}/schedule/${season}-${slug}-Scores-and-Fixtures`;
}

function getCurrentSeason(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  // European football season spans Aug-May
  // If we're in Jan-Jul, the season started the previous year
  const startYear = month >= 8 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

interface ScheduleEntry {
  homeTeam: string;
  awayTeam: string;
  date: string;
  matchReportUrl: string | null;
}

function parseSchedulePage(html: string): ScheduleEntry[] {
  const entries: ScheduleEntry[] = [];

  // FBref schedule tables have rows with data-stat attributes:
  //   data-stat="date" -> match date
  //   data-stat="home_team" -> home team (inside <a>)
  //   data-stat="away_team" -> away team (inside <a>)
  //   data-stat="match_report" -> link to match report
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)];

  for (const row of rows) {
    const content = row[1];

    // Extract date
    const dateMatch = content.match(/data-stat="date"[^>]*>[\s\S]*?(\d{4}-\d{2}-\d{2})/);
    if (!dateMatch) continue;
    const date = dateMatch[1];

    // Extract home team
    const homeMatch = content.match(
      /data-stat="home_team"[^>]*>[\s\S]*?<a[^>]*>([^<]+)<\/a>/,
    );
    if (!homeMatch) continue;

    // Extract away team
    const awayMatch = content.match(
      /data-stat="away_team"[^>]*>[\s\S]*?<a[^>]*>([^<]+)<\/a>/,
    );
    if (!awayMatch) continue;

    // Extract match report URL
    const reportMatch = content.match(
      /data-stat="match_report"[^>]*>[\s\S]*?<a\s+href="([^"]+)"/,
    );
    const matchReportUrl = reportMatch ? `https://fbref.com${reportMatch[1]}` : null;

    entries.push({
      homeTeam: homeMatch[1].trim(),
      awayTeam: awayMatch[1].trim(),
      date,
      matchReportUrl,
    });
  }

  return entries;
}

export async function scrapeFbrefForMissingMatches(
  repository: FbrefRepository,
  opts?: FbrefScraperOptions,
): Promise<{ scraped: number; enriched: number }> {
  const maxPerRun = opts?.maxPerRun ?? DEFAULT_MAX_PER_RUN;
  const delayMs = opts?.delayMs ?? DEFAULT_DELAY_MS;

  const missing = await repository.getMatchesMissingStatsWithComp(maxPerRun);
  if (missing.length === 0) {
    console.log('[fbref-scraper] No matches missing stats');
    return { scraped: 0, enriched: 0 };
  }

  console.log(`[fbref-scraper] Found ${missing.length} matches missing stats`);

  // Group by competition
  const byComp = new Map<string, typeof missing>();
  for (const m of missing) {
    const compCode = m.competitionCode;
    if (!FBREF_COMP_IDS[compCode]) {
      console.log(
        `[fbref-scraper] No FBref mapping for ${compCode}, skipping ${m.homeTeam} vs ${m.awayTeam}`,
      );
      continue;
    }
    if (!byComp.has(compCode)) byComp.set(compCode, []);
    byComp.get(compCode)!.push(m);
  }

  let scraped = 0;
  let enriched = 0;

  let browser;
  try {
    browser = await getBrowser();
  } catch (err) {
    console.error(
      '[fbref-scraper] Failed to launch browser:',
      err instanceof Error ? err.message : err,
    );
    return { scraped: 0, enriched: 0 };
  }

  const context = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  const season = getCurrentSeason();

  // Cache of schedule entries per competition
  const scheduleCache = new Map<string, ScheduleEntry[]>();

  try {
    for (const [compCode, matches] of byComp) {
      const compId = FBREF_COMP_IDS[compCode];

      // Check if we have a cached schedule page (within 24h)
      let scheduleEntries = scheduleCache.get(compCode);
      if (!scheduleEntries) {
        const cached = getFbrefScheduleCache(compCode);
        if (cached) {
          console.log(`[fbref-scraper] Using cached schedule for ${compCode}`);
          scheduleEntries = parseSchedulePage(cached);
        } else {
          // Fetch schedule page
          const scheduleUrl = buildScheduleUrl(compId, season);
          console.log(`[fbref-scraper] Fetching schedule: ${scheduleUrl}`);
          try {
            await page.goto(scheduleUrl, { waitUntil: 'networkidle', timeout: 30000 });
            await sleep(2000);
            const scheduleHtml = await page.content();

            // Store in cache
            insertFbrefRaw({
              url: scheduleUrl,
              pageType: 'schedule',
              competitionCode: compCode,
              content: scheduleHtml,
            });

            scheduleEntries = parseSchedulePage(scheduleHtml);
            console.log(
              `[fbref-scraper] Parsed ${scheduleEntries.length} schedule entries for ${compCode}`,
            );
            await sleep(delayMs);
          } catch (err) {
            console.error(
              `[fbref-scraper] Failed to fetch schedule for ${compCode}:`,
              err instanceof Error ? err.message : err,
            );
            continue;
          }
        }
        scheduleCache.set(compCode, scheduleEntries);
      }

      // For each missing match, find the match report URL from the schedule
      for (const match of matches) {
        const matchDate = match.utcDate.split('T')[0];

        // Find the schedule entry matching this match
        const entry = scheduleEntries.find(e => {
          // Date must be within 1 day (timezone differences)
          const daysDiff =
            Math.abs(new Date(e.date).getTime() - new Date(matchDate).getTime()) /
            (24 * 60 * 60 * 1000);
          if (daysDiff > 1) return false;
          return (
            fuzzyTeamMatch(e.homeTeam, match.homeTeam) &&
            fuzzyTeamMatch(e.awayTeam, match.awayTeam)
          );
        });

        if (!entry?.matchReportUrl) {
          console.log(
            `[fbref-scraper] No match report URL for ${match.homeTeam} vs ${match.awayTeam} (${matchDate})`,
          );
          continue;
        }

        console.log(`[fbref-scraper] Fetching match report: ${entry.matchReportUrl}`);
        try {
          await page.goto(entry.matchReportUrl, {
            waitUntil: 'networkidle',
            timeout: 30000,
          });
          await sleep(2000);
          const reportHtml = await page.content();

          // Store raw HTML
          insertFbrefRaw({
            url: entry.matchReportUrl,
            matchId: match.id,
            pageType: 'match_report',
            competitionCode: compCode,
            homeTeam: match.homeTeam,
            awayTeam: match.awayTeam,
            content: reportHtml,
          });
          scraped++;

          // Parse and enrich
          const parsed = parseFbrefMatchReport(reportHtml);
          if (!parsed) {
            console.log(
              `[fbref-scraper] Failed to parse report for ${match.homeTeam} vs ${match.awayTeam}`,
            );
            await sleep(delayMs);
            continue;
          }

          // Find matching DB entry
          const dbMatch = await repository.findRecentMatchByTeams(
            match.homeTeam,
            match.awayTeam,
            14,
            parsed.homeScore,
            parsed.awayScore,
          );
          if (dbMatch) {
            const hasEvents = dbMatch.events && dbMatch.events.length > 0;
            const hasStats =
              dbMatch.statistics &&
              Object.keys(dbMatch.statistics as Record<string, unknown>).length > 0;

            if (!hasEvents || !hasStats) {
              await repository.updateMatchStats(dbMatch.id, parsed.events, parsed.statistics);
              enriched++;
              console.log(
                `[fbref-scraper] Enriched ${parsed.homeTeam} ${parsed.homeScore}-${parsed.awayScore} ${parsed.awayTeam} (${parsed.events.length} events)`,
              );
            }
          } else {
            console.log(
              `[fbref-scraper] No DB match for ${parsed.homeTeam} vs ${parsed.awayTeam}`,
            );
          }
        } catch (err) {
          console.error(
            `[fbref-scraper] Error scraping ${match.homeTeam} vs ${match.awayTeam}:`,
            err instanceof Error ? err.message : err,
          );
        }

        await sleep(delayMs);
      }
    }
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }

  console.log(`[fbref-scraper] Done: scraped ${scraped}, enriched ${enriched}`);
  return { scraped, enriched };
}
