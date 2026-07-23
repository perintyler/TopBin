import { namesMatch } from '@topbin/matching';
import { FotMobClient } from './client.js';
import { LEAGUE_IDS } from './types.js';

const DELAY_MS = 3000;
const MAX_PER_RUN = 20;

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface FotmobMatchEvent {
  type: 'goal' | 'card' | 'subst';
  minute: number;
  extraMinute?: number;
  team: string;
  player: string;
  assist?: string;
  detail?: string;
}

export interface FotmobMatchStats {
  possession?: { home: string; away: string };
  shotsTotal?: { home: number; away: number };
  shotsOnGoal?: { home: number; away: number };
  xG?: { home: number; away: number };
  corners?: { home: number; away: number };
  fouls?: { home: number; away: number };
  saves?: { home: number; away: number };
  offsides?: { home: number; away: number };
  passes?: { home: number; away: number };
  passAccuracy?: { home: string; away: string };
}

export interface FotmobScraperRepository {
  getMatchesMissingStatsWithComp(limit: number): Promise<Array<{
    id: string;
    homeTeam: string;
    awayTeam: string;
    competitionCode: string;
    homeScore?: number;
    awayScore?: number;
  }>>;
  updateMatchStats(
    matchId: string,
    events: FotmobMatchEvent[],
    statistics: FotmobMatchStats,
  ): Promise<void>;
}

export interface FotmobMatchReference {
  id: string;
  homeName: string;
  awayName: string;
  homeScore: number | null;
  awayScore: number | null;
  utcTime: string;
  finished: boolean;
}

// ---------------------------------------------------------------------------
// League fixture cache (1 hour TTL)
// ---------------------------------------------------------------------------

const leagueCache = new Map<string, { fixtures: FotmobMatchReference[]; fetchedAt: number }>();
const LEAGUE_CACHE_TTL = 60 * 60 * 1000;

async function getLeagueFixtures(
  competitionCode: string,
  client: FotMobClient,
): Promise<FotmobMatchReference[]> {
  const leagueId = LEAGUE_IDS[competitionCode];
  if (!leagueId) return [];

  const cached = leagueCache.get(competitionCode);
  if (cached && Date.now() - cached.fetchedAt < LEAGUE_CACHE_TTL) return cached.fixtures;

  const leagueSlug = competitionCode.toLowerCase();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pp = await client.getLeagueFixtures(leagueId, leagueSlug) as any;
  const allMatches = pp?.fixtures?.allMatches || [];

  const fixtures: FotmobMatchReference[] = allMatches.map((m: any) => ({
    id: String(m.id),
    homeName: m.home?.name || '',
    awayName: m.away?.name || '',
    homeScore: m.home?.score ?? null,
    awayScore: m.away?.score ?? null,
    utcTime: m.status?.utcTime || '',
    finished: !!m.status?.finished,
  }));

  leagueCache.set(competitionCode, { fixtures, fetchedAt: Date.now() });
  console.log(`[fotmob] Cached ${fixtures.length} fixtures for ${competitionCode} (league ${leagueId})`);
  return fixtures;
}

function findFotMobMatch(
  fixtures: FotmobMatchReference[],
  homeTeam: string,
  awayTeam: string,
  homeScore?: number,
  awayScore?: number,
): FotmobMatchReference | undefined {
  return fixtures.find(f => {
    if (!f.finished) return false;
    if (!namesMatch(f.homeName, homeTeam) || !namesMatch(f.awayName, awayTeam)) return false;
    if (homeScore !== undefined && awayScore !== undefined) {
      if (f.homeScore !== homeScore || f.awayScore !== awayScore) return false;
    }
    return true;
  });
}

// ---------------------------------------------------------------------------
// Match Detail Parsing
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseEvents(pageProps: any): FotmobMatchEvent[] {
  const events: FotmobMatchEvent[] = [];
  const matchEvents = pageProps?.content?.matchFacts?.events?.events || [];
  const teams = pageProps?.header?.teams || [];
  const homeTeam = teams[0]?.name || 'Home';
  const awayTeam = teams[1]?.name || 'Away';

  for (const ev of matchEvents) {
    const isHome = ev.isHome === true;
    const team = isHome ? homeTeam : awayTeam;
    const minute = ev.time?.toString()?.match(/(\d+)/)?.[1];
    if (!minute) continue;
    const min = parseInt(minute);
    const addedTime = ev.overloadTime ? parseInt(ev.overloadTime) : undefined;

    if (ev.type === 'Goal') {
      events.push({
        type: 'goal',
        minute: min,
        ...(addedTime && { extraMinute: addedTime }),
        team,
        player: ev.nameStr || ev.player?.name || 'Unknown',
        ...(ev.assistStr && { assist: ev.assistStr.replace(/^assist by /i, '') }),
        ...(ev.ownGoal && { detail: 'Own Goal' }),
        ...(ev.isPenalty && { detail: 'Penalty' }),
      });
    } else if (ev.type === 'Card') {
      events.push({
        type: 'card',
        minute: min,
        ...(addedTime && { extraMinute: addedTime }),
        team,
        player: ev.nameStr || ev.player?.name || 'Unknown',
        detail: ev.card === 'Yellow' ? 'Yellow Card'
          : ev.card === 'Red' ? 'Red Card'
          : ev.card === 'YellowRed' ? 'Second Yellow'
          : ev.card,
      });
    } else if (ev.type === 'Substitution') {
      events.push({
        type: 'subst',
        minute: min,
        ...(addedTime && { extraMinute: addedTime }),
        team,
        player: ev.swap?.[0]?.name || ev.nameStr || 'Unknown',
        detail: ev.swap?.[1]?.name,
      });
    }
  }

  events.sort((a, b) => a.minute - b.minute || (a.extraMinute ?? 0) - (b.extraMinute ?? 0));
  return events;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseStats(pageProps: any): FotmobMatchStats {
  const stats: FotmobMatchStats = {};
  const periods = pageProps?.content?.stats?.Periods;
  if (!periods) return stats;

  const allStats = periods.All?.stats || [];
  for (const section of allStats) {
    for (const stat of section.stats || []) {
      const [home, away] = stat.stats || [];
      if (home === undefined || away === undefined) continue;

      switch (stat.key) {
        case 'BallPossesion':
          stats.possession = { home: `${home}%`, away: `${away}%` };
          break;
        case 'total_shots':
          stats.shotsTotal = { home: parseInt(home) || 0, away: parseInt(away) || 0 };
          break;
        case 'ShotsOnTarget':
          stats.shotsOnGoal = { home: parseInt(home) || 0, away: parseInt(away) || 0 };
          break;
        case 'expected_goals':
          stats.xG = { home: parseFloat(home) || 0, away: parseFloat(away) || 0 };
          break;
        case 'corners':
        case 'Corners':
          stats.corners = { home: parseInt(home) || 0, away: parseInt(away) || 0 };
          break;
        case 'fouls':
        case 'Fouls':
          stats.fouls = { home: parseInt(home) || 0, away: parseInt(away) || 0 };
          break;
        case 'saves':
        case 'Saves':
          stats.saves = { home: parseInt(home) || 0, away: parseInt(away) || 0 };
          break;
        case 'Offsides':
          stats.offsides = { home: parseInt(home) || 0, away: parseInt(away) || 0 };
          break;
        case 'accurate_passes': {
          const hp = String(home).match(/(\d+)/);
          const ap = String(away).match(/(\d+)/);
          if (hp && ap) stats.passes = { home: parseInt(hp[1]), away: parseInt(ap[1]) };
          const hpct = String(home).match(/\((\d+%)\)/);
          const apct = String(away).match(/\((\d+%)\)/);
          if (hpct && apct) stats.passAccuracy = { home: hpct[1], away: apct[1] };
          break;
        }
      }
    }
  }
  return stats;
}

// ---------------------------------------------------------------------------
// Main Scraper
// ---------------------------------------------------------------------------

export async function scrapeFotmobForMissingMatches(
  repository: FotmobScraperRepository,
  client?: FotMobClient,
  limit?: number,
): Promise<{ scraped: number; enriched: number; errors: string[] }> {
  const fotmob = client ?? new FotMobClient();
  const missing = await repository.getMatchesMissingStatsWithComp(limit ?? MAX_PER_RUN);

  if (missing.length === 0) {
    console.log('[fotmob] No matches missing stats');
    return { scraped: 0, enriched: 0, errors: [] };
  }

  console.log(`[fotmob] Found ${missing.length} matches missing stats`);

  let scraped = 0;
  let enriched = 0;
  const errors: string[] = [];

  // Group by competition to batch league fixture lookups
  const byComp = new Map<string, typeof missing>();
  for (const m of missing) {
    const list = byComp.get(m.competitionCode) || [];
    list.push(m);
    byComp.set(m.competitionCode, list);
  }

  for (const [compCode, matches] of Array.from(byComp.entries())) {
    if (!LEAGUE_IDS[compCode]) {
      console.log(`[fotmob] No FotMob league ID for ${compCode}, skipping ${matches.length} matches`);
      continue;
    }

    let fixtures: FotmobMatchReference[];
    try {
      fixtures = await getLeagueFixtures(compCode, fotmob);
      await sleep(DELAY_MS);
    } catch (err) {
      const msg = `Failed to fetch ${compCode} fixtures: ${err instanceof Error ? err.message : err}`;
      console.error(`[fotmob] ${msg}`);
      errors.push(msg);
      continue;
    }

    for (const match of matches) {
      const fotmobMatch = findFotMobMatch(fixtures, match.homeTeam, match.awayTeam, match.homeScore, match.awayScore);
      if (!fotmobMatch) {
        console.log(`[fotmob] No FotMob match for ${match.homeTeam} vs ${match.awayTeam}`);
        continue;
      }

      try {
        console.log(`[fotmob] Fetching match ${fotmobMatch.id}: ${match.homeTeam} vs ${match.awayTeam}`);
        const pageProps = await fotmob.getMatchDetails(parseInt(fotmobMatch.id));
        scraped++;

        const events = parseEvents(pageProps);
        const statistics = parseStats(pageProps);
        const hasEvents = events.length > 0;
        const hasStats = Object.keys(statistics).length > 0;

        if (hasEvents || hasStats) {
          await repository.updateMatchStats(match.id, events, statistics);
          enriched++;
          console.log(
            `[fotmob] Enriched ${match.homeTeam} vs ${match.awayTeam}: ${events.length} events, xG=${statistics.xG?.home ?? '?'}-${statistics.xG?.away ?? '?'}`,
          );
        } else {
          console.log(`[fotmob] No data parsed for ${match.homeTeam} vs ${match.awayTeam}`);
        }
      } catch (err) {
        const msg = `Error fetching ${match.homeTeam} vs ${match.awayTeam}: ${err instanceof Error ? err.message : err}`;
        console.error(`[fotmob] ${msg}`);
        errors.push(msg);
      }

      await sleep(DELAY_MS);
    }
  }

  console.log(`[fotmob] Done: scraped ${scraped}, enriched ${enriched}, errors: ${errors.length}`);
  return { scraped, enriched, errors };
}
