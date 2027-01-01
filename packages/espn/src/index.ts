// @topbin/espn — ESPN public API client (no auth required)

import { namesMatch } from '@topbin/matching';

// ============================================================
// Constants
// ============================================================

const SITE_BASE = 'https://site.web.api.espn.com/apis/site/v2/sports/soccer';
const STANDINGS_BASE = 'https://site.web.api.espn.com/apis/v2/sports/soccer';
const CORE_BASE = 'https://sports.core.api.espn.com/v2/sports/soccer/leagues';

export const LEAGUE_SLUGS: Record<string, string> = {
  PL: 'eng.1',
  PD: 'esp.1',
  BL1: 'ger.1',
  BL2: 'ger.2',
  SA: 'ita.1',
  FL1: 'fra.1',
  CL: 'uefa.champions',
  EL: 'uefa.europa',
  UECL: 'uefa.europa.conf',
  MLS: 'usa.1',
  DED: 'ned.1',
  BSA: 'bra.1',
  CLI: 'conmebol.libertadores',
  PPL: 'por.1',
  ELC: 'eng.2',
  EL1: 'eng.3',
  TSL: 'tur.1',
  CFL: 'cze.1',
  SPL: 'ksa.1',
  JJL: 'jpn.1',
  ZAP: 'rsa.1',
  ASL: 'arg.1',
  SAPL: 'rsa.1',
  LMX: 'mex.1',
  WC: 'fifa.world',
  EPL: 'pol.1',
  BL3: 'ger.3',
  CSA: 'conmebol.sudamericana',
  INT: 'fifa.friendly',
  UNL: 'uefa.nations',
  WCQ: 'fifa.worldq.uefa',
  CONCACAF_NL: 'concacaf.nations.league',
};

// Leagues that football-data.org does NOT cover but ESPN does
export const ESPN_ONLY_LEAGUES = ['TSL', 'CFL', 'SPL', 'EL1', 'BL2', 'MLS', 'JJL', 'ZAP', 'ASL', 'INT', 'UNL', 'WCQ', 'CONCACAF_NL'];

export const COMPETITION_NAMES: Record<string, string> = {
  PL: 'Premier League',
  PD: 'La Liga',
  BL1: 'Bundesliga',
  BL2: '2. Bundesliga',
  SA: 'Serie A',
  FL1: 'Ligue 1',
  CL: 'Champions League',
  EL: 'Europa League',
  UECL: 'Conference League',
  ELC: 'Championship',
  EL1: 'League One',
  WC: 'FIFA World Cup',
  MLS: 'MLS',
  CLI: 'Copa Libertadores',
  DED: 'Eredivisie',
  PPL: 'Primeira Liga',
  BSA: 'Série A (Brazil)',
  TSL: 'Süper Lig',
  EPL: 'Ekstraklasa',
  CFL: 'Czech First League',
  SPL: 'Saudi Pro League',
  BL3: '3. Bundesliga',
  JJL: 'J-League',
  ASL: 'Liga Profesional',
  SAPL: 'South African Premier League',
  ZAP: 'South African Premier League',
  LMX: 'Liga MX',
  INT: 'International Friendly',
  UNL: 'UEFA Nations League',
  WCQ: 'World Cup Qualifying',
  CONCACAF_NL: 'CONCACAF Nations League',
};

const DELAY_MS = 50;
const MAX_PER_RUN = 20;
const HIGHLIGHTS_MAX_PER_RUN_DEFAULT = 15;

// ============================================================
// Types
// ============================================================

export interface EspnCompetitor {
  team: { id: string; displayName: string; shortDisplayName: string; abbreviation: string; logo?: string };
  homeAway: 'home' | 'away';
  score?: string;
  statistics?: Array<{ name: string; displayValue: string }>;
  winner?: boolean;
  form?: string;
  records?: Array<{ summary: string }>;
}

export interface EspnDetail {
  clock?: { displayValue?: string };
  type?: { text?: string };
  scoringPlay?: boolean;
  yellowCards?: boolean;
  redCards?: boolean;
  penaltyKick?: boolean;
  ownGoal?: boolean;
  athletesInvolved?: Array<{ displayName?: string; shortName?: string }>;
  team?: { id?: string; displayName?: string };
}

export interface EspnCompetition {
  id: string;
  competitors: EspnCompetitor[];
  details?: EspnDetail[];
  status?: { type?: { name?: string; state?: string; completed?: boolean } };
  venue?: { fullName?: string };
  attendance?: number;
  broadcasts?: Array<{ names: string[] }>;
}

export interface EspnScoreboardEvent {
  id: string;
  date: string;
  name: string;
  shortName: string;
  competitions: EspnCompetition[];
}

export interface EspnBoxscoreStat {
  displayValue: string;
  label: string;
  name: string;
}

export interface EspnBoxscoreTeamStats {
  team: { displayName: string };
  statistics: EspnBoxscoreStat[];
}

export interface EspnKeyEvent {
  type?: { text?: string };
  clock?: { value?: number; displayValue?: string };
  scoringPlay?: boolean;
  team?: { id?: string; displayName?: string };
  participants?: Array<{ athlete?: { id?: string; displayName?: string } }>;
  penaltyKick?: boolean;
  ownGoal?: boolean;
  redCard?: boolean;
  yellowCard?: boolean;
}

export interface EspnSummary {
  boxscore?: { teams?: EspnBoxscoreTeamStats[] };
  keyEvents?: EspnKeyEvent[];
  header?: {
    competitions?: Array<{
      competitors?: EspnCompetitor[];
      details?: EspnDetail[];
    }>;
  };
  rosters?: Array<{
    homeAway?: string;
    formation?: string;
    roster: Array<{
      athlete?: { id?: string; displayName?: string; jersey?: string };
      position?: { abbreviation?: string };
      starter?: boolean;
      stats?: Array<{ name: string; displayValue: string }>;
    }>;
  }>;
  gameInfo?: {
    venue?: { fullName?: string; address?: { city?: string; country?: string } };
    attendance?: number;
    officials?: Array<{ displayName?: string }>;
  };
  commentary?: Array<{ time?: { displayValue?: string }; text?: string }>;
  odds?: Array<{ provider: { name: string }; details?: string; overUnder?: number }>;
  videos?: EspnRawVideo[];
}

export interface EspnRawVideo {
  id: number;
  headline: string;
  description?: string;
  duration: number;
  thumbnail?: string;
  links: {
    source?: { HD?: { href: string }; HLS?: { href: string }; full?: { href: string } };
    web?: { href: string };
    mobile?: { href: string };
  };
  tracking?: { coverageType?: string };
  images?: Array<{ url: string }>;
  geoRestrictions?: { countries?: string[] };
  timeRestrictions?: { expirationDate?: string };
}

export interface ScoreboardMatch {
  id: string;
  date: string;
  name: string;
  shortName: string;
  status: string;
  completed: boolean;
  venue?: string;
  attendance?: number;
  broadcasts?: string[];
  home: ScoreboardCompetitor;
  away: ScoreboardCompetitor;
}

export interface ScoreboardCompetitor {
  id: string;
  name: string;
  shortName: string;
  abbreviation: string;
  score?: number;
  form?: string;
  record?: string;
  logo?: string;
  winner?: boolean;
  stats?: Record<string, string>;
}

export interface MatchEvent {
  type: 'goal' | 'card' | 'subst';
  minute: number;
  extraMinute?: number;
  team: string;
  player: string;
  assist?: string;
  detail?: string;
}

export interface MatchStatPair {
  home: string | number;
  away: string | number;
}

export interface MatchDetailResult {
  events: MatchEvent[];
  statistics: Record<string, MatchStatPair>;
  rosters?: {
    home: RosterInfo;
    away: RosterInfo;
  };
  gameInfo?: {
    venue?: string;
    city?: string;
    country?: string;
    attendance?: number;
    referee?: string;
  };
  commentary?: Array<{ time?: string; text?: string }>;
  odds?: { provider: string; spread?: string; overUnder?: number };
  boxscoreRaw?: Record<string, { home: string; away: string }>;
}

export interface RosterInfo {
  formation?: string;
  lineup: PlayerInfo[];
  subs: PlayerInfo[];
}

export interface PlayerInfo {
  id: string;
  name: string;
  jersey?: string;
  position: string;
  starter?: boolean;
  stats: Record<string, string>;
}

export interface StandingEntry {
  teamId: string;
  teamName: string;
  abbreviation: string;
  logo?: string;
  rank: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
  note?: string;
  noteColor?: string;
}

export interface TeamInfo {
  id: string;
  name: string;
  shortName: string;
  abbreviation: string;
  logo?: string;
  color?: string;
}

export interface TeamDetail {
  id: string;
  name: string;
  shortName: string;
  abbreviation: string;
  color?: string;
  logo?: string;
  record?: string;
  standingSummary?: string;
  nextMatch?: { id: string; name: string; date: string };
  homeRecord: RecordSplit;
  awayRecord: RecordSplit;
}

export interface RecordSplit {
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
}

export interface TeamScheduleEntry {
  eventId: string;
  date: string;
  name: string;
  homeTeam: string;
  awayTeam: string;
  homeScore?: number;
  awayScore?: number;
  completed: boolean;
  result?: 'W' | 'L' | 'D';
}

export interface LeaderEntry {
  name: string;
  value: number;
  displayValue: string;
}

export interface LeaderCategory {
  category: string;
  leaders: LeaderEntry[];
}

export interface TeamSeasonStats {
  teamName: string;
  defensive: Record<string, string>;
  general: Record<string, string>;
  goalKeeping: Record<string, string>;
  offensive: Record<string, string>;
}

export interface MatchRow {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
  competition: string;
  competitionCode: string;
  status: string;
  utcDate: string;
}

export interface TimeWindow {
  from: Date;
  to: Date;
}

export interface MatchReference {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeScore?: number;
  awayScore?: number;
  competitionCode: string;
  utcDate: string;
}

export interface VideoInfo {
  id: string;
  headline: string;
  description?: string;
  duration?: number;
  thumbnail?: string;
  mp4Url?: string;
  hlsUrl?: string;
  webUrl?: string;
  coverageType?: string;
  geoRestrictions?: string[];
  expirationDate?: string;
}

export interface HighlightEntry {
  id: string;
  title: string;
  homeTeam: string;
  awayTeam: string;
  homeScore?: number;
  awayScore?: number;
  league: string;
  leagueCode: string;
  videoUrl?: string;
  videoEmbed?: string;
  thumbnailUrl?: string;
  matchDate: string;
  publishedAt: string;
  source: string;
  duration?: string;
}

/** Minimal repository interface for ESPN scraper operations */
export interface EspnRepository {
  getMatchesMissingStatsWithComp(limit: number): Promise<MatchReference[]>;
  updateMatchStats(matchId: string, events: MatchEvent[], statistics: Record<string, MatchStatPair>): Promise<void>;
  getRecentFinishedMatches(limit: number): Promise<MatchReference[]>;
  getHighlightsBySource(source: string): Promise<Array<{ homeTeam: string; awayTeam: string; publishedAt?: string }>>;
  upsertHighlights(highlights: HighlightEntry[], source: string): Promise<{ inserted: number }>;
}

// ============================================================
// Internal helpers
// ============================================================

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

let lastRequestTime = 0;

async function espnFetch(url: string): Promise</* eslint-disable @typescript-eslint/no-explicit-any */ any> {
  const now = Date.now();
  const elapsed = now - lastRequestTime;
  if (elapsed < DELAY_MS) {
    await sleep(DELAY_MS - elapsed);
  }
  lastRequestTime = Date.now();
  const res = await fetch(url, {
    headers: { 'Accept': 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new Error(`ESPN API ${res.status}: ${url}`);
  }
  return res.json();
}

function siteApi(path: string): Promise<any> { return espnFetch(`${SITE_BASE}${path}`); }
function standingsApi(path: string): Promise<any> { return espnFetch(`${STANDINGS_BASE}${path}`); }
function coreApi(path: string): Promise<any> { return espnFetch(`${CORE_BASE}${path}`); }

function parseClock(display?: string): { minute: number; extraMinute?: number } {
  if (!display) return { minute: 0 };
  const extra = display.match(/^(\d+)'\+(\d+)'?$/);
  if (extra) {
    return { minute: parseInt(extra[1]), extraMinute: parseInt(extra[2]) };
  }
  const plain = display.match(/^(\d+)'?$/);
  if (plain) {
    return { minute: parseInt(plain[1]) };
  }
  return { minute: 0 };
}

function extractEventsFromKeyEvents(keyEvents: any[]): MatchEvent[] {
  const events: MatchEvent[] = [];
  for (const ke of keyEvents) {
    const typeText: string = ke.type?.text || '';
    const { minute, extraMinute } = parseClock(ke.clock?.displayValue);
    const team: string = ke.team?.displayName || '';
    const player: string = ke.participants?.[0]?.athlete?.displayName || 'Unknown';

    if (typeText === 'Goal' || typeText === 'Penalty - Scored') {
      const detail = ke.ownGoal ? 'Own Goal'
        : ke.penaltyKick || typeText === 'Penalty - Scored' ? 'Penalty'
          : 'Normal Goal';
      const assist: string | undefined = ke.participants?.[1]?.athlete?.displayName;
      events.push({
        type: 'goal',
        minute,
        ...(extraMinute ? { extraMinute } : {}),
        team,
        player,
        ...(assist ? { assist } : {}),
        detail,
      });
    } else if (typeText === 'Penalty - Missed' || typeText === 'Penalty - Saved') {
      continue;
    } else if (typeText === 'Yellow Card') {
      events.push({
        type: 'card',
        minute,
        ...(extraMinute ? { extraMinute } : {}),
        team,
        player,
        detail: 'Yellow Card',
      });
    } else if (typeText === 'Red Card') {
      events.push({
        type: 'card',
        minute,
        ...(extraMinute ? { extraMinute } : {}),
        team,
        player,
        detail: 'Red Card',
      });
    } else if (typeText === 'Substitution') {
      const playerOut: string = ke.participants?.[1]?.athlete?.displayName || 'Unknown';
      events.push({
        type: 'subst',
        minute,
        ...(extraMinute ? { extraMinute } : {}),
        team,
        player,
        detail: playerOut,
      });
    }
  }
  return events;
}

const STAT_MAP: Record<string, { key: string; type: string }> = {
  possessionPct: { key: 'possession', type: 'string' },
  possession: { key: 'possession', type: 'string' },
  totalShots: { key: 'shotsTotal', type: 'number' },
  shotsOnTarget: { key: 'shotsOnGoal', type: 'number' },
  wonCorners: { key: 'corners', type: 'number' },
  cornerKicks: { key: 'corners', type: 'number' },
  foulsCommitted: { key: 'fouls', type: 'number' },
  totalPasses: { key: 'passes', type: 'number' },
  passingAccuracy: { key: 'passAccuracy', type: 'string' },
  passPct: { key: 'passAccuracy', type: 'string' },
  saves: { key: 'saves', type: 'number' },
  offsides: { key: 'offsides', type: 'number' },
};

function resolveHomeAway(teams: any[], homeTeamName: string): { homeStats: any[]; awayStats: any[] } {
  let homeStats: any[] = [];
  let awayStats: any[] = [];
  for (const t of teams) {
    if (namesMatch(t.team.displayName, homeTeamName)) {
      homeStats = t.statistics;
    } else {
      awayStats = t.statistics;
    }
  }
  if (homeStats.length === 0 && awayStats.length === 0) {
    homeStats = teams[0].statistics;
    awayStats = teams[1].statistics;
  }
  return { homeStats, awayStats };
}

function extractStatsFromBoxscore(teams: any[], homeTeamName: string, _awayTeamName: string): Record<string, MatchStatPair> {
  if (teams.length < 2) return {};
  const { homeStats, awayStats } = resolveHomeAway(teams, homeTeamName);
  const stats: Record<string, MatchStatPair> = {};
  const homeLookup = new Map<string, string>(homeStats.map((s: any) => [s.name, s.displayValue]));
  const awayLookup = new Map<string, string>(awayStats.map((s: any) => [s.name, s.displayValue]));

  for (const [espnName, mapping] of Object.entries(STAT_MAP)) {
    const homeVal = homeLookup.get(espnName);
    const awayVal = awayLookup.get(espnName);
    if (homeVal === undefined || awayVal === undefined) continue;

    if (mapping.key === 'possession') {
      stats[mapping.key] = { home: `${homeVal}%`, away: `${awayVal}%` };
    } else if (mapping.key === 'passAccuracy') {
      const hPct = (parseFloat(homeVal) * 100).toFixed(0);
      const aPct = (parseFloat(awayVal) * 100).toFixed(0);
      stats[mapping.key] = { home: `${hPct}%`, away: `${aPct}%` };
    } else if (mapping.type === 'string') {
      stats[mapping.key] = { home: homeVal, away: awayVal };
    } else {
      stats[mapping.key] = { home: parseFloat(homeVal), away: parseFloat(awayVal) };
    }
  }
  return stats;
}

function extractAllBoxscoreStats(teams: any[], homeTeamName: string, _awayTeamName: string): Record<string, { home: string; away: string }> {
  if (teams.length < 2) return {};
  const { homeStats, awayStats } = resolveHomeAway(teams, homeTeamName);
  const result: Record<string, { home: string; away: string }> = {};
  const homeLookup = new Map<string, string>(homeStats.map((s: any) => [s.name, s.displayValue]));
  for (const s of awayStats) {
    const homeVal = homeLookup.get(s.name);
    if (homeVal !== undefined) {
      result[s.name] = { home: homeVal, away: s.displayValue };
    }
  }
  return result;
}

function isPlayableMp4(url?: string): boolean {
  if (!url) return false;
  return true;
}

function mapRawVideo(v: any): VideoInfo {
  const rawMp4 = v.links?.source?.HD?.href || v.links?.source?.full?.href;
  return {
    id: v.id,
    headline: v.headline,
    description: v.description,
    duration: v.duration,
    thumbnail: v.thumbnail || v.images?.[0]?.url,
    mp4Url: isPlayableMp4(rawMp4) ? rawMp4 : undefined,
    hlsUrl: v.links?.source?.HLS?.href,
    webUrl: v.links?.web?.href || v.links?.mobile?.href,
    coverageType: v.tracking?.coverageType,
    geoRestrictions: v.geoRestrictions?.countries,
    expirationDate: v.timeRestrictions?.expirationDate,
  };
}

// ============================================================
// Public API functions
// ============================================================

/** Expand YYYYMMDD (or YYYY-MM-DD) start/end into individual YYYYMMDD strings (max 14 days).
 *  site.web.api.espn.com returns 400 on date ranges (YYYYMMDD-YYYYMMDD) and 200 on single dates. */
function expandDates(date: string, dateTo?: string): string[] {
  const clean = (s: string) => s.replace(/-/g, '');
  const startStr = clean(date);
  if (!dateTo) return [startStr];
  const endStr = clean(dateTo);
  if (endStr <= startStr) return [startStr];

  const toDate = (s: string) =>
    new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T12:00:00Z`);
  const cur = toDate(startStr);
  const end = toDate(endStr);
  const dates: string[] = [];
  while (cur <= end && dates.length < 14) {
    dates.push(cur.toISOString().split('T')[0].replace(/-/g, ''));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return dates;
}

function mapScoreboardEvents(events: any[]): ScoreboardMatch[] {
  return events.map((event: any) => {
    const comp = event.competitions[0];
    const home = comp.competitors.find((c: any) => c.homeAway === 'home');
    const away = comp.competitors.find((c: any) => c.homeAway === 'away');

    const mapCompetitor = (c: any): ScoreboardCompetitor => ({
      id: c.team.id,
      name: c.team.displayName,
      shortName: c.team.shortDisplayName,
      abbreviation: c.team.abbreviation,
      score: c.score !== undefined ? parseInt(c.score) : undefined,
      form: c.form,
      record: c.records?.[0]?.summary,
      logo: c.team.logo,
      winner: c.winner,
      stats: c.statistics ? Object.fromEntries(c.statistics.map((s: any) => [s.name, s.displayValue])) : undefined,
    });

    return {
      id: event.id,
      date: event.date,
      name: event.name,
      shortName: event.shortName,
      status: comp.status?.type?.name || 'UNKNOWN',
      completed: comp.status?.type?.completed || false,
      venue: comp.venue?.fullName,
      attendance: comp.attendance,
      broadcasts: comp.broadcasts?.flatMap((b: any) => b.names),
      home: mapCompetitor(home),
      away: mapCompetitor(away),
    };
  });
}

export async function fetchScoreboard(leagueSlug: string, date: string, dateTo?: string): Promise<ScoreboardMatch[]> {
  const dates = expandDates(date, dateTo);
  const results = await Promise.allSettled(
    dates.map(async d => {
      const path = `/${leagueSlug}/scoreboard?dates=${d}`;
      try {
        return await siteApi(path);
      } catch (error) {
        // Some ESPN regions serve only the standard scoreboard host.
        if (!(error instanceof Error) || !/^ESPN API (403|404|5\d\d):/.test(error.message)) throw error;
        return espnFetch(`https://site.api.espn.com/apis/site/v2/sports/soccer${path}`);
      }
    }),
  );

  const seenIds = new Set<string>();
  const allEvents: any[] = [];
  let succeeded = 0;
  let lastError: unknown;

  for (const r of results) {
    if (r.status === 'fulfilled') {
      succeeded++;
      for (const ev of r.value?.events || []) {
        if (!seenIds.has(ev.id)) {
          seenIds.add(ev.id);
          allEvents.push(ev);
        }
      }
    } else {
      lastError = r.reason;
    }
  }

  if (succeeded === 0 && lastError) throw lastError;
  return mapScoreboardEvents(allEvents);
}

export async function fetchMatchesForLeagues(competitionCodes: string[], window: TimeWindow): Promise<MatchRow[]> {
  const dateFrom = window.from.toISOString().split('T')[0].replace(/-/g, '');
  const dateTo = window.to.toISOString().split('T')[0].replace(/-/g, '');
  const results: MatchRow[] = [];

  for (const code of competitionCodes) {
    const slug = LEAGUE_SLUGS[code];
    if (!slug) continue;
    try {
      const events = await fetchScoreboard(slug, dateFrom, dateTo);
      for (const ev of events) {
        if (!ev.completed) continue;
        results.push({
          id: `espn-${ev.id}`,
          homeTeam: ev.home.name,
          awayTeam: ev.away.name,
          homeScore: ev.home.score ?? 0,
          awayScore: ev.away.score ?? 0,
          competition: COMPETITION_NAMES[code] || code,
          competitionCode: code,
          status: 'FINISHED',
          utcDate: ev.date,
        });
      }
    } catch (err) {
      console.error(`[espn] Failed to fetch scoreboard for ${code} (${slug}):`, err);
    }
  }
  return results;
}

export async function fetchMatchDetail(eventId: string, leagueSlug: string, homeTeam: string, awayTeam: string): Promise<MatchDetailResult> {
  const data = await siteApi(`/${leagueSlug}/summary?event=${eventId}`);

  let events: MatchEvent[] = [];
  if (data.keyEvents && data.keyEvents.length > 0) {
    events = extractEventsFromKeyEvents(data.keyEvents);
  }

  let statistics: Record<string, MatchStatPair> = {};
  let boxscoreRaw: Record<string, { home: string; away: string }> | undefined;
  if (data.boxscore?.teams) {
    statistics = extractStatsFromBoxscore(data.boxscore.teams, homeTeam, awayTeam);
    boxscoreRaw = extractAllBoxscoreStats(data.boxscore.teams, homeTeam, awayTeam);
  }

  let rosters: MatchDetailResult['rosters'];
  if (data.rosters && data.rosters.length >= 2) {
    const mapRoster = (r: any): RosterInfo => {
      const players: PlayerInfo[] = r.roster.map((entry: any) => ({
        id: entry.athlete?.id ?? '',
        name: entry.athlete?.displayName ?? 'Unknown',
        jersey: entry.athlete?.jersey,
        position: entry.position?.abbreviation ?? '',
        starter: entry.starter,
        stats: entry.stats ? Object.fromEntries(entry.stats.map((s: any) => [s.name, s.displayValue])) : {},
      }));
      return {
        formation: r.formation,
        lineup: players.filter((p: PlayerInfo) => p.starter),
        subs: players.filter((p: PlayerInfo) => !p.starter),
      };
    };
    const homeRoster = data.rosters.find((r: any) => r.homeAway === 'home') || data.rosters[0];
    const awayRoster = data.rosters.find((r: any) => r.homeAway === 'away') || data.rosters[1];
    rosters = { home: mapRoster(homeRoster), away: mapRoster(awayRoster) };
  }

  let gameInfo: MatchDetailResult['gameInfo'];
  if (data.gameInfo) {
    gameInfo = {
      venue: data.gameInfo.venue?.fullName,
      city: data.gameInfo.venue?.address?.city,
      country: data.gameInfo.venue?.address?.country,
      attendance: data.gameInfo.attendance,
      referee: data.gameInfo.officials?.[0]?.displayName,
    };
  }

  let commentary: MatchDetailResult['commentary'];
  if (data.commentary && data.commentary.length > 0) {
    commentary = data.commentary.map((c: any) => ({
      time: c.time?.displayValue,
      text: c.text,
    }));
  }

  let odds: MatchDetailResult['odds'];
  if (data.odds && data.odds.length > 0) {
    const o = data.odds[0];
    odds = {
      provider: o.provider.name,
      spread: o.details,
      overUnder: o.overUnder,
    };
  }

  return { events, statistics, rosters, gameInfo, commentary, odds, boxscoreRaw };
}

export async function fetchStandings(leagueSlug: string): Promise<StandingEntry[]> {
  const data = await standingsApi(`/${leagueSlug}/standings`);
  if (!data.children || data.children.length === 0) return [];

  const entries = data.children[0].standings.entries;
  return entries.map((e: any, i: number) => {
    const statVal = (name: string): number => {
      const s = e.stats.find((s: any) => s.name === name);
      return s ? parseFloat(s.displayValue) : 0;
    };
    return {
      teamId: e.team.id,
      teamName: e.team.displayName,
      abbreviation: e.team.abbreviation,
      logo: e.team.logos?.[0]?.href,
      rank: statVal('rank') || i + 1,
      played: statVal('gamesPlayed'),
      wins: statVal('wins'),
      draws: statVal('ties'),
      losses: statVal('losses'),
      goalsFor: statVal('pointsFor'),
      goalsAgainst: statVal('pointsAgainst'),
      goalDifference: statVal('pointDifferential'),
      points: statVal('points'),
      note: e.note?.description,
      noteColor: e.note?.color,
    };
  });
}

export async function fetchTeams(leagueSlug: string): Promise<TeamInfo[]> {
  const data = await siteApi(`/${leagueSlug}/teams`);
  const teams = data.sports?.[0]?.leagues?.[0]?.teams || [];
  return teams.map((t: any) => ({
    id: t.team.id,
    name: t.team.displayName,
    shortName: t.team.shortDisplayName,
    abbreviation: t.team.abbreviation,
    logo: t.team.logos?.[0]?.href || t.team.logo,
    color: t.team.color,
  }));
}

export async function fetchTeamDetail(leagueSlug: string, teamId: string): Promise<TeamDetail> {
  const data = await siteApi(`/${leagueSlug}/teams/${teamId}`);
  const t = data.team;
  const record = t.record?.items?.[0];
  const statVal = (name: string): number => record?.stats?.find((s: any) => s.name === name)?.value ?? 0;

  return {
    id: t.id,
    name: t.displayName,
    shortName: t.shortDisplayName,
    abbreviation: t.abbreviation,
    color: t.color,
    logo: t.logos?.[0]?.href,
    record: record?.summary,
    standingSummary: t.standingSummary,
    nextMatch: t.nextEvent?.[0] ? {
      id: t.nextEvent[0].id,
      name: t.nextEvent[0].name,
      date: t.nextEvent[0].date,
    } : undefined,
    homeRecord: {
      wins: statVal('homeWins'),
      draws: statVal('homeTies'),
      losses: statVal('homeLosses'),
      goalsFor: statVal('homePointsFor'),
      goalsAgainst: statVal('homePointsAgainst'),
    },
    awayRecord: {
      wins: statVal('awayWins'),
      draws: statVal('awayTies'),
      losses: statVal('awayLosses'),
      goalsFor: statVal('awayPointsFor'),
      goalsAgainst: statVal('awayPointsAgainst'),
    },
  };
}

export async function fetchTeamSchedule(leagueSlug: string, teamId: string): Promise<TeamScheduleEntry[]> {
  const data = await siteApi(`/${leagueSlug}/teams/${teamId}/schedule`);
  return (data.events || []).map((e: any) => {
    const comp = e.competitions[0];
    const home = comp.competitors.find((c: any) => c.homeAway === 'home');
    const away = comp.competitors.find((c: any) => c.homeAway === 'away');
    const completed = comp.status?.type?.completed || false;

    let result: 'W' | 'L' | 'D' | undefined;
    if (completed) {
      const us = comp.competitors.find((c: any) => c.team.displayName === data.team.displayName);
      if (us?.winner === true) result = 'W';
      else if (us?.winner === false) result = 'L';
      else result = 'D';
    }

    return {
      eventId: e.id,
      date: e.date,
      name: e.shortName,
      homeTeam: home?.team.displayName || '',
      awayTeam: away?.team.displayName || '',
      homeScore: completed && home?.score?.displayValue ? parseInt(home.score.displayValue) : undefined,
      awayScore: completed && away?.score?.displayValue ? parseInt(away.score.displayValue) : undefined,
      completed,
      result,
    };
  });
}

export async function fetchLeagueLeaders(leagueSlug: string, season?: number, limit = 10): Promise<LeaderCategory[]> {
  const s = season || new Date().getFullYear();
  const data = await coreApi(`/${leagueSlug}/seasons/${s}/types/1/leaders?limit=${limit}`);
  if (!data.categories) return [];

  const results: LeaderCategory[] = [];
  for (const cat of data.categories) {
    const leaders: LeaderEntry[] = [];
    for (const l of cat.leaders) {
      let name: string | undefined = l.athlete?.displayName;
      if (!name && l.athlete?.$ref) {
        try {
          const athlete = await espnFetch(l.athlete.$ref);
          name = athlete.displayName;
        } catch { /* skip unresolvable */ }
      }
      leaders.push({
        name: name || 'Unknown',
        value: l.value,
        displayValue: l.displayValue,
      });
    }
    results.push({ category: cat.displayName, leaders });
  }
  return results;
}

export async function fetchTeamSeasonStats(leagueSlug: string, teamId: string, season?: number): Promise<TeamSeasonStats | null> {
  const s = season || new Date().getFullYear();
  const data = await coreApi(`/${leagueSlug}/seasons/${s}/types/1/teams/${teamId}/statistics`);
  if (!data.splits?.categories) return null;

  const result: TeamSeasonStats = {
    teamName: data.team?.displayName || '',
    defensive: {},
    general: {},
    goalKeeping: {},
    offensive: {},
  };

  for (const cat of data.splits.categories) {
    const bucket =
      cat.name === 'Defensive' ? result.defensive
        : cat.name === 'General' ? result.general
          : cat.displayName === 'Goal Keeping' ? result.goalKeeping
            : cat.name === 'Offensive' ? result.offensive
              : null;
    if (!bucket) continue;
    for (const stat of cat.stats) {
      bucket[stat.name] = stat.displayValue;
    }
  }
  return result;
}

export async function findEspnEvent(match: MatchReference): Promise<string | null> {
  const leagueSlug = LEAGUE_SLUGS[match.competitionCode];
  if (!leagueSlug) {
    console.log(`[espn] No league slug for ${match.competitionCode}`);
    return null;
  }

  const d = new Date(match.utcDate.split('T')[0] + 'T12:00:00Z');
  const dayBefore = new Date(d.getTime() - 24 * 60 * 60 * 1000).toISOString().split('T')[0].replace(/-/g, '');
  const matchDay = d.toISOString().split('T')[0].replace(/-/g, '');
  const dayAfter = new Date(d.getTime() + 24 * 60 * 60 * 1000).toISOString().split('T')[0].replace(/-/g, '');

  const dayResults = await Promise.allSettled([
    siteApi(`/${leagueSlug}/scoreboard?dates=${dayBefore}`),
    siteApi(`/${leagueSlug}/scoreboard?dates=${matchDay}`),
    siteApi(`/${leagueSlug}/scoreboard?dates=${dayAfter}`),
  ]);

  const seenIds = new Set<string>();
  const events: any[] = [];
  for (const r of dayResults) {
    if (r.status === 'fulfilled' && Array.isArray(r.value?.events)) {
      for (const ev of r.value.events) {
        if (!seenIds.has(ev.id)) {
          seenIds.add(ev.id);
          events.push(ev);
        }
      }
    }
  }

  if (events.length === 0) {
    console.log(`[espn] No events found for ${dayBefore}-${dayAfter} in ${leagueSlug}`);
    return null;
  }

  for (const event of events) {
    const comp = event.competitions[0];
    if (!comp) continue;
    const home = comp.competitors.find((c: any) => c.homeAway === 'home');
    const away = comp.competitors.find((c: any) => c.homeAway === 'away');
    if (!home || !away) continue;

    const homeMatch = namesMatch(home.team.displayName, match.homeTeam) || namesMatch(home.team.shortDisplayName, match.homeTeam);
    const awayMatch = namesMatch(away.team.displayName, match.awayTeam) || namesMatch(away.team.shortDisplayName, match.awayTeam);

    if (homeMatch && awayMatch) {
      if (match.homeScore !== undefined && match.awayScore !== undefined) {
        const espnHome = home.score !== undefined ? parseInt(home.score) : undefined;
        const espnAway = away.score !== undefined ? parseInt(away.score) : undefined;
        if (espnHome !== undefined && espnAway !== undefined && (espnHome !== match.homeScore || espnAway !== match.awayScore)) {
          console.log(`[espn] Score mismatch for ${match.homeTeam} vs ${match.awayTeam}: espn ${espnHome}-${espnAway} vs db ${match.homeScore}-${match.awayScore}`);
        }
      }
      return event.id;
    }
  }

  console.log(`[espn] No team match for ${match.homeTeam} vs ${match.awayTeam} among ${events.length} events on ${match.utcDate.split('T')[0]}`);
  return null;
}

export async function fetchEspnMatchStats(eventId: string, leagueSlug: string, homeTeam: string, awayTeam: string): Promise<{ events: MatchEvent[]; statistics: Record<string, MatchStatPair> }> {
  const detail = await fetchMatchDetail(eventId, leagueSlug, homeTeam, awayTeam);
  return { events: detail.events, statistics: detail.statistics };
}

export async function scrapeEspnForMissingMatches(repository: EspnRepository): Promise<{ scraped: number; enriched: number; errors: string[] }> {
  const missing = await repository.getMatchesMissingStatsWithComp(MAX_PER_RUN);
  if (missing.length === 0) {
    console.log('[espn] No matches missing stats');
    return { scraped: 0, enriched: 0, errors: [] };
  }
  console.log(`[espn] Found ${missing.length} matches missing stats`);

  let scraped = 0;
  let enriched = 0;
  const errors: string[] = [];

  for (const match of missing) {
    const leagueSlug = LEAGUE_SLUGS[match.competitionCode];
    if (!leagueSlug) {
      errors.push(`No ESPN league slug for ${match.competitionCode}`);
      continue;
    }
    try {
      console.log(`[espn] Looking up ${match.homeTeam} vs ${match.awayTeam} (${match.competitionCode}, ${match.utcDate.split('T')[0]})`);
      const eventId = await findEspnEvent(match);
      if (!eventId) {
        errors.push(`No ESPN event: ${match.homeTeam} vs ${match.awayTeam}`);
        continue;
      }
      scraped++;
      console.log(`[espn] Found event ${eventId} for ${match.homeTeam} vs ${match.awayTeam}`);

      const { events, statistics } = await fetchEspnMatchStats(eventId, leagueSlug, match.homeTeam, match.awayTeam);
      const hasEvents = events.length > 0;
      const hasStats = Object.keys(statistics).length > 0;

      if (hasEvents || hasStats) {
        await repository.updateMatchStats(match.id, events, statistics);
        enriched++;
        console.log(`[espn] Enriched ${match.homeTeam} vs ${match.awayTeam}: ${events.length} events, ${Object.keys(statistics).length} stat categories`);
      } else {
        console.log(`[espn] No data from ESPN for event ${eventId}`);
        errors.push(`No data: ${match.homeTeam} vs ${match.awayTeam} (event ${eventId})`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[espn] Error for ${match.homeTeam} vs ${match.awayTeam}: ${msg}`);
      errors.push(`Error: ${match.homeTeam} vs ${match.awayTeam}: ${msg}`);
    }
  }

  console.log(`[espn] Done: scraped ${scraped}, enriched ${enriched}`);
  return { scraped, enriched, errors };
}

export async function fetchMatchHighlights(eventId: string, leagueSlug: string, opts?: { highlightsOnly?: boolean }): Promise<VideoInfo[]> {
  const data = await siteApi(`/${leagueSlug}/summary?event=${eventId}`);
  if (!data.videos || data.videos.length === 0) return [];

  const mapped = data.videos.map(mapRawVideo);
  if (opts?.highlightsOnly !== false) {
    return mapped.filter((v: VideoInfo) => v.coverageType === 'Highlights');
  }
  return mapped;
}

export async function fetchHighlightsForMissingMatches(repository: EspnRepository, limit?: number): Promise<{ found: number; inserted: number; errors: string[] }> {
  const maxPerRun = limit ?? HIGHLIGHTS_MAX_PER_RUN_DEFAULT;
  const allMatches = await repository.getRecentFinishedMatches(200);
  const existingEspnHighlights = await repository.getHighlightsBySource('espn');
  const existingKeys = new Set(existingEspnHighlights.map(h => {
    const date = h.publishedAt?.split('T')[0];
    return `${h.homeTeam.toLowerCase()}:${h.awayTeam.toLowerCase()}:${date}`;
  }));

  const LEAGUE_VIDEO_PRIORITY: Record<string, number> = {
    PL: 0, CL: 1, PD: 2, BL1: 3, SA: 4, FL1: 5, EL: 6, MLS: 7,
  };

  const candidates = allMatches.filter(m => {
    const leagueSlug = LEAGUE_SLUGS[m.competitionCode];
    if (!leagueSlug) return false;
    const date = m.utcDate.split('T')[0];
    const key = `${m.homeTeam.toLowerCase()}:${m.awayTeam.toLowerCase()}:${date}`;
    return !existingKeys.has(key);
  }).sort((a, b) => {
    const pa = LEAGUE_VIDEO_PRIORITY[a.competitionCode] ?? 99;
    const pb = LEAGUE_VIDEO_PRIORITY[b.competitionCode] ?? 99;
    return pa - pb;
  }).slice(0, maxPerRun);

  if (candidates.length === 0) {
    console.log('[espn-highlights] No candidate matches for highlight fetching');
    return { found: 0, inserted: 0, errors: [] };
  }
  console.log(`[espn-highlights] Checking ${candidates.length} matches for ESPN highlight videos`);

  let found = 0;
  let inserted = 0;
  const errors: string[] = [];

  for (const match of candidates) {
    const leagueSlug = LEAGUE_SLUGS[match.competitionCode];
    if (!leagueSlug) continue;

    try {
      const eventId = await findEspnEvent(match);
      if (!eventId) continue;

      const allVideos = await fetchMatchHighlights(eventId, leagueSlug, { highlightsOnly: false });
      if (allVideos.length === 0) continue;

      const highlightReels = allVideos.filter(v =>
        v.coverageType === 'Highlight' || v.coverageType === 'Highlights'
        || /game highlight/i.test(v.headline));
      const videos = highlightReels.length > 0 ? highlightReels : allVideos.slice(0, 1);
      found += videos.length;

      const date = match.utcDate.split('T')[0];
      const highlights: HighlightEntry[] = videos.map(v => {
        // wsc-style MP4s (licensed clips) expire within days — prefer HLS which lasts much longer.
        // Named dm_... MP4s (ESPN-owned) are stable and can be served directly.
        const isWscMp4 = v.mp4Url?.includes('/motion/wsc/');
        const videoUrl = isWscMp4 ? (v.hlsUrl || v.mp4Url) : (v.mp4Url || v.hlsUrl);
        const hasPlayableUrl = !!videoUrl;
        const embedHtml = !hasPlayableUrl
          ? `<iframe src="https://www.espn.com/watch/syndicatedplayer/_/id/${v.id}" allow="autoplay; encrypted-media" style="width:100%;height:100%;border:none;"></iframe>`
          : undefined;

        return {
          id: `espn-${v.id}`,
          title: v.headline,
          homeTeam: match.homeTeam,
          awayTeam: match.awayTeam,
          homeScore: match.homeScore,
          awayScore: match.awayScore,
          league: match.competitionCode,
          leagueCode: match.competitionCode,
          videoUrl: hasPlayableUrl ? videoUrl : undefined,
          videoEmbed: embedHtml,
          thumbnailUrl: v.thumbnail,
          matchDate: date,
          publishedAt: match.utcDate,
          source: 'espn',
          duration: v.duration ? `${Math.floor(v.duration / 60)}:${String(v.duration % 60).padStart(2, '0')}` : undefined,
        };
      });

      const { inserted: ins } = await repository.upsertHighlights(highlights, 'espn');
      inserted += ins;
      console.log(`[espn-highlights] ${match.homeTeam} vs ${match.awayTeam}: ${videos.length} videos, ${ins} new`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[espn-highlights] Error for ${match.homeTeam} vs ${match.awayTeam}: ${msg}`);
      errors.push(`${match.homeTeam} vs ${match.awayTeam}: ${msg}`);
    }
  }

  console.log(`[espn-highlights] Done: found ${found} videos, inserted ${inserted}`);
  return { found, inserted, errors };
}

// ============================================================
// EspnClient class (retained for backward compatibility)
// ============================================================

export interface EspnClientOptions {
  delayMs?: number;
  fetchFn?: typeof fetch;
}

export class EspnClient {
  private delayMs: number;
  private lastRequestTime = 0;
  private fetchFn: typeof fetch;

  constructor(options?: EspnClientOptions) {
    this.delayMs = options?.delayMs ?? 1500;
    this.fetchFn = options?.fetchFn ?? fetch.bind(globalThis);
  }

  private async throttle(): Promise<void> {
    const now = Date.now();
    const elapsed = now - this.lastRequestTime;
    if (elapsed < this.delayMs) {
      await new Promise(r => setTimeout(r, this.delayMs - elapsed));
    }
    this.lastRequestTime = Date.now();
  }

  private async get<T>(url: string): Promise<T> {
    await this.throttle();
    const res = await this.fetchFn(url, {
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`ESPN API ${res.status}: ${url}`);
    return res.json() as Promise<T>;
  }

  async getScoreboard(leagueSlug: string, date: string): Promise<EspnScoreboardEvent[]> {
    const data = await this.get<{ events?: EspnScoreboardEvent[] }>(
      `${SITE_BASE}/${leagueSlug}/scoreboard?dates=${date.replace(/-/g, '')}`
    );
    return data.events ?? [];
  }

  async getSummary(leagueSlug: string, eventId: string): Promise<EspnSummary> {
    return this.get<EspnSummary>(
      `${SITE_BASE}/${leagueSlug}/summary?event=${eventId}`
    );
  }

  async getVideos(leagueSlug: string, eventId: string): Promise<EspnRawVideo[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const summary: any = await this.getSummary(leagueSlug, eventId);
    return summary.videos ?? [];
  }
}
