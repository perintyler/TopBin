// @topbin/footystats — Footystats AJAX API scraper
//
// DISABLED by default (ENABLE_FOOTYSTATS_API=false). Requires manual setup:
// 1. Chrome running with `--remote-debugging-port=9222`
// 2. A valid footystats.org session (visit any page manually once to pass Cloudflare)
//
// Uses footystats.org's internal AJAX endpoint `POST /ajax_h2h_neo.php` to get
// structured match stats (score, events, possession, shots, xG, etc.).
//
// Flow:
// 1. Connect to Chrome via CDP (must be running with --remote-debugging-port=9222
//    and have footystats.org cookies from a previous manual visit)
// 2. For each match missing stats, navigate to the H2H page to discover matchId + teamIds
// 3. Call the AJAX endpoint via page.evaluate(fetch(...)) -- inherits browser cookies
// 4. Parse the structured HTML response (content2) for stats

import {
  insertFootystatsRaw,
  markFootystatsProcessed,
  getScrapedMatchIds,
  getH2HCache,
  setH2HCache,
} from '@topbin/db';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MatchEvent = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MatchStats = any;

/** Minimal repository interface for the footystats API scraper. */
export interface FootystatsApiRepository {
  getMatchesMissingStatsWithComp(limit: number): Promise<Array<{
    id: string;
    homeTeam: string;
    awayTeam: string;
    competitionCode: string;
    homeScore?: number;
    awayScore?: number;
  }>>;
  getMatchesWithSparseStats(limit: number): Promise<Array<{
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

interface GoalEvent {
  type: 'goal';
  minute: number;
  extraMinute?: number;
  team: string;
  player: string;
  assist?: string;
  detail?: string;
}

interface ParsedContent2 {
  events: GoalEvent[];
  statistics: Record<string, { home: string | number; away: string | number }>;
  homeScore: number;
  awayScore: number;
}

interface H2HInfo {
  matchIds: string[];
  homeTeamId: number;
  awayTeamId: number;
}

const LEAGUE_COUNTRY: Record<string, string> = {
  PL: 'england',
  SA: 'italy',
  PD: 'spain',
  FL1: 'france',
  BL1: 'germany',
  BL2: 'germany',
  DED: 'netherlands',
  CL: 'europe',
  PPL: 'portugal',
  EL: 'europe',
  UECL: 'europe',
  ELC: 'england',
  EL1: 'england',
  TSL: 'turkey',
  EPL: 'poland',
  SPL: 'saudi-arabia',
};

/** Competition code -> footystats fixtures page slug (country/league-name/matches) */
const LEAGUE_FIXTURES_URL: Record<string, string> = {
  PL: 'england/premier-league',
  SA: 'italy/serie-a',
  PD: 'spain/la-liga',
  FL1: 'france/ligue-1',
  BL1: 'germany/bundesliga',
  BL2: 'germany/2-bundesliga',
  DED: 'netherlands/eredivisie',
  CL: 'europe/uefa-champions-league',
  PPL: 'portugal/liga-nos',
  EL: 'europe/uefa-europa-league',
  UECL: 'europe/uefa-europa-conference-league',
  ELC: 'england/championship',
  EL1: 'england/league-one',
  TSL: 'turkey/super-lig',
  EPL: 'poland/ekstraklasa',
  SPL: 'saudi-arabia/saudi-pro-league',
};

const DELAY_MS = 3000;
const MAX_PER_RUN = 20;

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** DB team name -> footystats slug (only for names that don't slugify correctly) */
const SLUG_OVERRIDES: Record<string, string> = {
  'tottenham': 'tottenham-hotspur-fc',
  'tottenham hotspur': 'tottenham-hotspur-fc',
  'wolves': 'wolverhampton-wanderers-fc',
  'wolverhampton': 'wolverhampton-wanderers-fc',
  'wolverhampton wanderers': 'wolverhampton-wanderers-fc',
  'man united': 'manchester-united-fc',
  'man city': 'manchester-city-fc',
  'brighton': 'brighton-hove-albion-fc',
  'brighton & hove albion': 'brighton-hove-albion-fc',
  'west ham': 'west-ham-united-fc',
  'west ham united': 'west-ham-united-fc',
  'newcastle': 'newcastle-united-fc',
  'newcastle united': 'newcastle-united-fc',
  'nottingham': 'nottingham-forest-fc',
  'nottingham forest': 'nottingham-forest-fc',
  'bournemouth': 'afc-bournemouth',
  'afc bournemouth': 'afc-bournemouth',
  'leeds': 'leeds-united-fc',
  'leeds united': 'leeds-united-fc',
  'sunderland': 'sunderland-afc',
  'sunderland afc': 'sunderland-afc',
  'stoke': 'stoke-city-fc',
  'stoke city': 'stoke-city-fc',
  'leicester': 'leicester-city-fc',
  'leicester city': 'leicester-city-fc',
  'hull': 'hull-city-afc',
  'hull city': 'hull-city-afc',
  'swansea': 'swansea-city-afc',
  'swansea city': 'swansea-city-afc',
  'bristol city': 'bristol-city-fc',
  'norwich': 'norwich-city-fc',
  'norwich city': 'norwich-city-fc',
  'coventry': 'coventry-city-fc',
  'coventry city': 'coventry-city-fc',
  'derby': 'derby-county-fc',
  'derby county': 'derby-county-fc',
  'ipswich': 'ipswich-town-fc',
  'ipswich town': 'ipswich-town-fc',
  'qpr': 'queens-park-rangers-fc',
  'queens park rangers': 'queens-park-rangers-fc',
  'pne': 'preston-north-end-fc',
  'preston north end': 'preston-north-end-fc',
  'preston': 'preston-north-end-fc',
  'west brom': 'west-bromwich-albion-fc',
  'west bromwich albion': 'west-bromwich-albion-fc',
  'sheff utd': 'sheffield-united-fc',
  'sheffield united': 'sheffield-united-fc',
  'sheff wed': 'sheffield-wednesday-fc',
  'sheffield wednesday': 'sheffield-wednesday-fc',
  'charlton': 'charlton-athletic-fc',
  'charlton athletic': 'charlton-athletic-fc',
  'blackburn': 'blackburn-rovers-fc',
  'blackburn rovers': 'blackburn-rovers-fc',
};

function teamSlug(name: string): string {
  const lower = name.toLowerCase().trim();
  if (SLUG_OVERRIDES[lower]) return SLUG_OVERRIDES[lower];
  return (
    lower
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // strip diacritics
      .replace(/&/g, 'and')
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') + '-fc'
  );
}

function buildH2HUrl(homeTeam: string, awayTeam: string, country: string): string {
  return `https://footystats.org/${country}/${teamSlug(homeTeam)}-vs-${teamSlug(awayTeam)}-h2h-stats`;
}

/**
 * Extract ALL matchIds and the two main teamIds from an H2H page.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function extractMatchInfo(page: any): Promise<{
  matchIds: string[];
  homeTeamId: number | null;
  awayTeamId: number | null;
}> {
  return page.evaluate(() => {
    const matchIds: string[] = [];
    const seen = new Set<string>();
    for (const a of document.querySelectorAll('a[href*="h2h-stats#"]')) {
      const hash = (a.getAttribute('href') || '').split('#')[1];
      if (hash && /^\d+$/.test(hash) && !seen.has(hash)) {
        seen.add(hash);
        matchIds.push(hash);
      }
    }
    const teamIds: number[] = [];
    const seenTeams = new Set<number>();
    for (const a of document.querySelectorAll('a[href*="/clubs/"]')) {
      const m = (a.getAttribute('href') || '').match(/\/clubs\/[a-z0-9-]+-(\d+)/);
      if (m) {
        const id = parseInt(m[1]);
        if (!seenTeams.has(id)) {
          seenTeams.add(id);
          teamIds.push(id);
        }
      }
    }
    return { matchIds, homeTeamId: teamIds[0] || null, awayTeamId: teamIds[1] || null };
  });
}

/**
 * Scrape a league's fixtures page and extract matchId -> team pairing mappings.
 * Caches all discovered pairings for future use.
 * The fixtures page is NOT rate-limited (unlike individual H2H pages).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function scrapeFixturesPage(page: any, competitionCode: string): Promise<Map<string, H2HInfo>> {
  const leagueSlug = LEAGUE_FIXTURES_URL[competitionCode];
  if (!leagueSlug) return new Map();

  const url = `https://footystats.org/${leagueSlug}/matches`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await sleep(3000);

  const title = await page.title();
  if (
    title.includes('Just a moment') ||
    title.includes('Checking') ||
    title.includes('Upgrade')
  ) {
    return new Map();
  }

  // Extract all h2h links: href="/country/team1-vs-team2-h2h-stats#matchId"
  // Group by team pairing (slug pair) -> matchIds + teamIds
  const pairings: {
    pairings: Record<string, { matchIds: string[]; homeSlug: string; awaySlug: string }>;
    teamIdMap: Record<string, number>;
  } = await page.evaluate(() => {
    const result: Record<string, { matchIds: string[]; homeSlug: string; awaySlug: string }> = {};
    for (const a of document.querySelectorAll('a[href*="h2h-stats#"]')) {
      const href = a.getAttribute('href') || '';
      const slugMatch = href.match(/\/([a-z0-9-]+)-vs-([a-z0-9-]+)-h2h-stats#(\d+)/);
      if (!slugMatch) continue;
      const [, homeSlug, awaySlug, matchId] = slugMatch;
      const key = `${homeSlug}__${awaySlug}`;
      if (!result[key]) result[key] = { matchIds: [], homeSlug, awaySlug };
      if (!result[key].matchIds.includes(matchId)) result[key].matchIds.push(matchId);
    }
    // Also get teamIds from club links near each pairing
    const teamIdMap: Record<string, number> = {};
    for (const a of document.querySelectorAll('a[href*="/clubs/"]')) {
      const m = (a.getAttribute('href') || '').match(/\/clubs\/([a-z0-9-]+)-(\d+)/);
      if (m) teamIdMap[m[1]] = parseInt(m[2]);
    }
    return { pairings: result, teamIdMap };
  });

  const resultMap = new Map<string, H2HInfo>();
  for (const [key, val] of Object.entries(pairings.pairings)) {
    const { matchIds, homeSlug, awaySlug } = val as { matchIds: string[]; homeSlug: string; awaySlug: string };
    const homeTeamId =
      pairings.teamIdMap[homeSlug.replace(/-fc$/, '')] || pairings.teamIdMap[homeSlug];
    const awayTeamId =
      pairings.teamIdMap[awaySlug.replace(/-fc$/, '')] || pairings.teamIdMap[awaySlug];
    if (!homeTeamId || !awayTeamId) continue;
    const data: H2HInfo = { matchIds, homeTeamId, awayTeamId };
    resultMap.set(key, data);
    // Cache for future use
    setH2HCache(homeSlug, awaySlug, data);
  }

  return resultMap;
}

/**
 * Call POST /ajax_h2h_neo.php from within the browser context (inherits cookies).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchH2HData(page: any, homeTeamId: number, awayTeamId: number, matchId: string): Promise<any> {
  try {
    return await page.evaluate(
      async (p: { z: number; zz: number; zzzz: string }) => {
        const body = new URLSearchParams();
        body.set('z', String(p.z));
        body.set('zz', String(p.zz));
        body.set('zzzz', p.zzzz);
        const resp = await fetch('/ajax_h2h_neo.php', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: body.toString(),
        });
        if (!resp.ok) return null;
        return resp.json();
      },
      { z: homeTeamId, zz: awayTeamId, zzzz: matchId },
    );
  } catch {
    return null;
  }
}

/**
 * Parse content2 HTML from the AJAX response into stats + events.
 */
function parseContent2(html: string, homeTeam: string, awayTeam: string): ParsedContent2 | null {
  const statistics: Record<string, { home: string | number; away: string | number }> = {};

  // Score
  const scoreMatch = html.match(/(\d+)\s*(?:<[^>]*>)*\s*-\s*(?:<[^>]*>)*\s*(\d+)/);
  if (!scoreMatch) return null;

  const homeScore = parseInt(scoreMatch[1]);
  const awayScore = parseInt(scoreMatch[2]);

  // Stats rows: <tr class='row'><td class='item key'>Label</td><td>HomeVal</td><td>AwayVal</td></tr>
  const rowRe = /<tr[^>]*class=['"][^'"]*row[^'"]*['"][^>]*>([\s\S]*?)<\/tr>/gi;
  let rm;
  while ((rm = rowRe.exec(html)) !== null) {
    const cellRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    const cells: string[] = [];
    let cm;
    while ((cm = cellRe.exec(rm[1])) !== null) {
      cells.push(cm[1].replace(/<[^>]*>/g, '').trim());
    }
    if (cells.length < 3) continue;

    // First row may merge header + Possession (6 cells: Data, Team1, Team2, Possession, 40%, 60%)
    // Normal rows have 3 cells: Label, HomeVal, AwayVal
    let label: string;
    let homeVal: string;
    let awayVal: string;
    if (cells.length >= 6) {
      // Header row -- check if it contains Possession
      const possIdx = cells.findIndex(c => c.toLowerCase() === 'possession');
      if (possIdx >= 0 && possIdx + 2 < cells.length) {
        label = cells[possIdx];
        homeVal = cells[possIdx + 1];
        awayVal = cells[possIdx + 2];
      } else {
        continue;
      }
    } else {
      [label, homeVal, awayVal] = cells;
    }

    // Stop at H2H summary tables
    const lowerLabel = label.toLowerCase();
    if (
      lowerLabel.includes('scored per game') ||
      lowerLabel.includes('head to head') ||
      lowerLabel.includes('over 0.5')
    )
      break;

    switch (lowerLabel) {
      case 'possession':
        statistics.possession = { home: homeVal, away: awayVal };
        break;
      case 'shots on target':
        statistics.shotsOnGoal = { home: parseInt(homeVal) || 0, away: parseInt(awayVal) || 0 };
        break;
      case 'shots':
      case 'total shots':
        statistics.shotsTotal = { home: parseInt(homeVal) || 0, away: parseInt(awayVal) || 0 };
        break;
      case 'xg':
      case 'expected goals':
      case 'expected goals (xg)':
        statistics.xG = { home: parseFloat(homeVal) || 0, away: parseFloat(awayVal) || 0 };
        break;
      case 'corners':
      case 'corner kicks':
        statistics.corners = { home: parseInt(homeVal) || 0, away: parseInt(awayVal) || 0 };
        break;
      case 'fouls':
        statistics.fouls = { home: parseInt(homeVal) || 0, away: parseInt(awayVal) || 0 };
        break;
      case 'offsides':
        statistics.offsides = { home: parseInt(homeVal) || 0, away: parseInt(awayVal) || 0 };
        break;
      case 'shots off target':
        statistics.shotsOffTarget = {
          home: parseInt(homeVal) || 0,
          away: parseInt(awayVal) || 0,
        };
        break;
      case 'cards':
        statistics.cards = { home: parseInt(homeVal) || 0, away: parseInt(awayVal) || 0 };
        break;
    }
  }

  // Goal events
  const events: GoalEvent[] = [];
  parseGoalEvents(html, homeTeam, awayTeam, events);
  events.sort((a, b) => a.minute - b.minute || (a.extraMinute ?? 0) - (b.extraMinute ?? 0));

  return { events, statistics, homeScore, awayScore };
}

function parseGoalEvents(
  html: string,
  homeTeam: string,
  awayTeam: string,
  events: GoalEvent[],
): void {
  // Goal section is between data-parents='stats' and 'Possession'
  const statsIdx = html.indexOf("data-parents='stats'");
  const possIdx = html.indexOf('Possession');
  if (statsIdx === -1 || possIdx === -1) return;

  const goalSection = html.slice(statsIdx, possIdx);

  // Each goal is in a <div class='w100 cf'> block with:
  //   - Center div (w10): minute in <span>32'</span>
  //   - Left div (w45, before w10): home team player (right-aligned)
  //   - Right div (w45, after w10): away team player (left-aligned, with pl05e)
  const goalBlocks = goalSection.split(/<div class='w100 cf'>/gi).slice(1);

  for (const block of goalBlocks) {
    const minMatch = block.match(/>(\d+)(?:\+(\d+))?'<\/span>/);
    if (!minMatch) continue;

    const minute = parseInt(minMatch[1]);
    const extraMinute = minMatch[2] ? parseInt(minMatch[2]) : undefined;

    const playerMatch = block.match(
      /<a[^>]*href=['"]\/players\/[^'"]*['"][^>]*>([^<]+)<\/a>/,
    );
    if (!playerMatch) continue;

    const player = playerMatch[1].trim();

    // Home vs away: if player link appears before the w10 center div, it's home
    const w10Idx = block.indexOf('w10');
    const playerIdx = block.indexOf(playerMatch[0]);
    const team = playerIdx < w10Idx ? homeTeam : awayTeam;

    // Assist: second player link preceded by fa-share icon
    const assistMatch = block.match(/fa-share[\s\S]*?<\/i>\s*([^<]+)<\/a>/);
    const assist = assistMatch ? assistMatch[1].trim() : undefined;

    // Detail: own goal or penalty
    let detail: string | undefined;
    if (/own\s*goal/i.test(block)) detail = 'Own Goal';
    else if (/penalty/i.test(block)) detail = 'Penalty';

    if (!events.some(e => e.player === player && e.minute === minute)) {
      events.push({
        type: 'goal',
        minute,
        ...(extraMinute !== undefined && { extraMinute }),
        team,
        player,
        ...(assist && { assist }),
        ...(detail && { detail }),
      });
    }
  }
}

// --- Main ---

export async function scrapeFootystatsApiForMissingMatches(
  repository: FootystatsApiRepository,
): Promise<{ scraped: number; enriched: number; errors: string[] }> {
  const missing = await repository.getMatchesMissingStatsWithComp(MAX_PER_RUN);
  const sparse = await repository.getMatchesWithSparseStats(MAX_PER_RUN);
  const errors: string[] = [];

  // Deduplicate: missing stats first, then sparse (to re-enrich with fuller data)
  const seenIds = new Set<string>();
  const sparseIds = new Set(sparse.map(m => m.id));
  const allMatches = [...missing, ...sparse].filter(m => {
    if (seenIds.has(m.id)) return false;
    seenIds.add(m.id);
    return true;
  });

  if (allMatches.length === 0) {
    return { scraped: 0, enriched: 0, errors };
  }

  // Filter to supported leagues
  const supported = allMatches
    .filter(m => LEAGUE_COUNTRY[m.competitionCode])
    .slice(0, MAX_PER_RUN);

  if (supported.length === 0) {
    return { scraped: 0, enriched: 0, errors };
  }

  // Connect to Chrome debug session (must already have footystats cookies)
  const { chromium } = await import('playwright');
  let browser;
  try {
    browser = await chromium.connectOverCDP('http://localhost:9222');
  } catch {
    const msg =
      'No Chrome debug session on port 9222. Start Chrome with: chrome --remote-debugging-port=9222';
    return { scraped: 0, enriched: 0, errors: [msg] };
  }

  const context = browser.contexts()[0] || (await browser.newContext());
  const page = await context.newPage();

  let scraped = 0;
  let enriched = 0;
  const alreadyScraped = getScrapedMatchIds();

  // Navigate to footystats.org so fetch() calls use the right origin + cookies
  try {
    await page.goto('https://footystats.org', {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    });
    await sleep(1000);
    const title = await page.title();
    if (title.includes('Just a moment') || title.includes('Checking')) {
      return { scraped: 0, enriched: 0, errors: ['Cloudflare blocked'] };
    }
  } catch {
    return { scraped: 0, enriched: 0, errors: ['Failed to load footystats.org'] };
  }

  const fixturesLoaded = new Set<string>();

  try {
    for (const match of supported) {
      const country = LEAGUE_COUNTRY[match.competitionCode];
      const h2hUrl = buildH2HUrl(match.homeTeam, match.awayTeam, country);
      void h2hUrl; // derived but not directly used (matchIds come from fixtures page)

      try {
        const homeSlug = teamSlug(match.homeTeam);
        const awaySlug = teamSlug(match.awayTeam);

        // Step 1: Check cache before navigating
        let info = getH2HCache(homeSlug, awaySlug) as H2HInfo | null;
        if (!info) {
          // Load fixtures page for this league (NOT rate-limited) to discover matchIds
          if (!fixturesLoaded.has(match.competitionCode)) {
            await scrapeFixturesPage(page, match.competitionCode);
            fixturesLoaded.add(match.competitionCode);
            // Navigate back to footystats homepage for AJAX calls
            await page.goto('https://footystats.org', {
              waitUntil: 'domcontentloaded',
              timeout: 15000,
            });
            await sleep(1000);
          }
          // Try cache again after loading fixtures
          info = getH2HCache(homeSlug, awaySlug) as H2HInfo | null;
          if (!info) {
            errors.push(`No matchIds for ${match.homeTeam} vs ${match.awayTeam}`);
            continue;
          }
        }

        // Step 3: Try each matchId until we find one whose score matches our DB match
        const isSparse = sparseIds.has(match.id);
        let matched = false;

        for (const matchId of info.matchIds) {
          if (alreadyScraped.has(matchId) && !isSparse) continue;

          const h2hData = await fetchH2HData(page, info.homeTeamId, info.awayTeamId, matchId);

          if (!h2hData?.content2) {
            await sleep(1000);
            continue;
          }

          // Parse to check score
          const parsed = parseContent2(h2hData.content2, match.homeTeam, match.awayTeam);
          if (!parsed) {
            await sleep(1000);
            continue;
          }

          // Check if this match's score matches what we have in the DB
          const scoreMatches =
            match.homeScore !== undefined && match.awayScore !== undefined
              ? parsed.homeScore === match.homeScore && parsed.awayScore === match.awayScore
              : true; // If no score in DB, accept first valid result

          if (!scoreMatches) {
            await sleep(1000);
            continue;
          }

          // Cache raw response
          const rawId = insertFootystatsRaw({
            url: `ajax_h2h_neo/${matchId}`,
            matchId,
            pageType: 'ajax_h2h',
            leagueSlug: match.competitionCode,
            homeTeam: match.homeTeam,
            awayTeam: match.awayTeam,
            content: JSON.stringify(h2hData),
          });
          scraped++;

          // Update DB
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

            // For sparse matches, always re-enrich (they have stats but missing fields)
            if (!hasEvents || !hasStats || isSparse) {
              await repository.updateMatchStats(dbMatch.id, parsed.events, parsed.statistics);
              enriched++;
            }
          }

          markFootystatsProcessed(rawId);
          matched = true;
          break;
        }

        if (!matched) {
          errors.push(`No matching matchId for ${match.homeTeam} vs ${match.awayTeam}`);
        }
      } catch (err) {
        const msg = `${match.homeTeam} vs ${match.awayTeam}: ${err instanceof Error ? err.message : err}`;
        errors.push(msg);
      }

      await sleep(DELAY_MS);
    }
  } finally {
    await page.close().catch(() => {});
  }

  return { scraped, enriched, errors };
}

// Re-export extractMatchInfo for potential external use
export { extractMatchInfo as _extractMatchInfo };
