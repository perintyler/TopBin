// ---------------------------------------------------------------------------
// TTLCache – lightweight in-memory cache with per-entry expiry
// ---------------------------------------------------------------------------

class TTLCache<T> {
  private store = new Map<string, { data: T; expiresAt: number }>();

  constructor(private defaultTTL: number) {}

  get(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.data;
  }

  set(key: string, data: T, ttl?: number): void {
    this.store.set(key, {
      data,
      expiresAt: Date.now() + (ttl ?? this.defaultTTL),
    });
  }

  clear(): void {
    this.store.clear();
  }
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TimeWindow {
  from: Date;
  to: Date;
}

export interface QuotaUsage {
  used: number;
  limit: number;
  resetsAt: string;
}

export interface MatchEvent {
  type: 'goal' | 'card' | 'subst';
  minute: number;
  extraMinute?: number;
  team: string;
  player: string;
  assist?: string;
  detail: string;
}

export interface NumPair {
  home: number;
  away: number;
}

export interface StrPair {
  home: string;
  away: string;
}

export interface MatchStatistics {
  possession?: StrPair;
  shotsOnGoal?: NumPair;
  shotsTotal?: NumPair;
  xG?: NumPair;
  corners?: NumPair;
  fouls?: NumPair;
  passes?: NumPair;
  passAccuracy?: StrPair;
  saves?: NumPair;
}

export interface FixtureDetail {
  events: MatchEvent[];
  statistics: MatchStatistics;
}

export interface Highlight {
  id: string;
  title: string;
  homeTeam: string;
  awayTeam: string;
  homeScore?: number;
  awayScore?: number;
  league: string;
  leagueCode: string | undefined;
  thumbnailUrl: string;
  publishedAt: string;
  source: 'api-football';
}

export interface MatchDetail {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
  competition: string;
  competitionCode: string;
  status: string;
  utcDate: string;
  events?: MatchEvent[];
  statistics?: MatchStatistics;
}

export interface ApiFootballData {
  highlights: Highlight[];
  matchDetails: MatchDetail[];
}

export interface ApiFootballOptions {
  apiKey: string;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const API_BASE = 'https://v3.football.api-sports.io';

// Caches: fixture list is short-lived, events/stats are long-lived (don't change after FT)
const fixtureCache = new TTLCache<unknown[]>(5 * 60 * 1000); // 5 min
const detailCache = new TTLCache<FixtureDetail>(24 * 60 * 60 * 1000); // 24h

// ---------------------------------------------------------------------------
// Rate limit tracking (100 req/day on free tier)
// ---------------------------------------------------------------------------

let dailyRequestCount = 0;
let dailyResetAt = nextMidnightUTC();

function nextMidnightUTC(): number {
  const now = new Date();
  const tomorrow = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );
  return tomorrow.getTime();
}

function trackRequest(): boolean {
  const now = Date.now();
  if (now >= dailyResetAt) {
    dailyRequestCount = 0;
    dailyResetAt = nextMidnightUTC();
  }
  if (dailyRequestCount >= 90) {
    // leave 10 req buffer
    console.warn(
      `[api-football] Daily quota nearly exhausted (${dailyRequestCount}/100), skipping`,
    );
    return false;
  }
  dailyRequestCount++;
  return true;
}

// ---------------------------------------------------------------------------
// getQuotaUsage
// ---------------------------------------------------------------------------

export function getQuotaUsage(): QuotaUsage {
  return {
    used: dailyRequestCount,
    limit: 100,
    resetsAt: new Date(dailyResetAt).toISOString(),
  };
}

// ---------------------------------------------------------------------------
// League filter: only fetch detail for these leagues
// ---------------------------------------------------------------------------

const INTERESTING_LEAGUE_IDS = new Set<number>([
  39, // Premier League
  140, // La Liga
  135, // Serie A
  78, // Bundesliga
  61, // Ligue 1
  2, // Champions League
  3, // Europa League
  848, // Conference League
  253, // MLS
  13, // Copa Libertadores
  88, // Eredivisie
  94, // Primeira Liga
]);

// ---------------------------------------------------------------------------
// API fetch helper
// ---------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */
async function apiFetch(path: string, apiKey: string): Promise<any[] | null> {
  if (!apiKey) {
    console.warn('[api-football] No apiKey provided');
    return null;
  }
  if (!trackRequest()) return null;

  const url = `${API_BASE}${path}`;
  console.log(`[api-football] GET ${path} (req #${dailyRequestCount})`);

  const res = await fetch(url, {
    headers: { 'x-apisports-key': apiKey },
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    console.error(`[api-football] ${res.status} ${res.statusText} for ${path}`);
    return null;
  }

  const json = (await res.json()) as { response: any[]; errors?: Record<string, unknown> };

  if (json.errors && Object.keys(json.errors).length > 0) {
    console.error('[api-football] API errors:', json.errors);
    return null;
  }

  return json.response;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ---------------------------------------------------------------------------
// fetchFixturesForDate
// ---------------------------------------------------------------------------

export async function fetchFixturesForDate(
  dateStr: string,
  opts: ApiFootballOptions,
): Promise<any[]> {
  const cached = fixtureCache.get(dateStr);
  if (cached) return cached;

  const fixtures = await apiFetch(`/fixtures?date=${dateStr}&status=FT`, opts.apiKey);
  if (!fixtures) return [];

  fixtureCache.set(dateStr, fixtures);
  return fixtures;
}

// ---------------------------------------------------------------------------
// fetchFixtureDetail
// ---------------------------------------------------------------------------

export async function fetchFixtureDetail(
  fixtureId: number,
  opts: ApiFootballOptions,
): Promise<FixtureDetail | null> {
  const cacheKey = String(fixtureId);
  const cached = detailCache.get(cacheKey);
  if (cached) return cached;

  // Fetch events and stats in parallel (2 requests)
  const [rawEvents, rawStats] = await Promise.all([
    apiFetch(`/fixtures/events?fixture=${fixtureId}`, opts.apiKey),
    apiFetch(`/fixtures/statistics?fixture=${fixtureId}`, opts.apiKey),
  ]);

  // If both failed (e.g. rate limited), don't cache the empty result
  if (rawEvents === null && rawStats === null) return null;

  const events: MatchEvent[] = (rawEvents || []).map((e: any) => ({
    type: e.type === 'Goal' ? 'goal' : e.type === 'Card' ? 'card' : 'subst',
    minute: e.time.elapsed,
    extraMinute: e.time.extra ?? undefined,
    team: e.team.name,
    player: e.player.name,
    assist: e.assist?.name ?? undefined,
    detail: e.detail,
  }));

  const statistics = parseStats(rawStats || []);
  const detail: FixtureDetail = { events, statistics };
  detailCache.set(cacheKey, detail);
  return detail;
}

// ---------------------------------------------------------------------------
// parseStats helper
// ---------------------------------------------------------------------------

function parseStats(teams: any[]): MatchStatistics {
  if (teams.length < 2) return {};

  const home = teams[0].statistics as { type: string; value: unknown }[];
  const away = teams[1].statistics as { type: string; value: unknown }[];

  function find(stats: { type: string; value: unknown }[], type: string): unknown {
    return stats.find((s) => s.type === type)?.value ?? null;
  }

  function numPair(type: string): NumPair | undefined {
    const h = find(home, type);
    const a = find(away, type);
    if (h == null && a == null) return undefined;
    return { home: Number(h) || 0, away: Number(a) || 0 };
  }

  function strPair(type: string): StrPair | undefined {
    const h = find(home, type);
    const a = find(away, type);
    if (h == null && a == null) return undefined;
    return { home: String(h ?? ''), away: String(a ?? '') };
  }

  return {
    possession: strPair('Ball Possession'),
    shotsOnGoal: numPair('Shots on Goal'),
    shotsTotal: numPair('Total Shots'),
    xG: numPair('expected_goals'),
    corners: numPair('Corner Kicks'),
    fouls: numPair('Fouls'),
    passes: numPair('Total passes'),
    passAccuracy: strPair('Passes accurate'),
    saves: numPair('Goalkeeper Saves'),
  };
}

// ---------------------------------------------------------------------------
// League code mapping
// ---------------------------------------------------------------------------

const LEAGUE_CODE_MAP: Record<number, string> = {
  39: 'PL',
  140: 'PD',
  135: 'SA',
  78: 'BL1',
  61: 'FL1',
  2: 'CL',
  3: 'EL',
  848: 'UECL',
  253: 'MLS',
  13: 'CLI',
  88: 'DED',
  94: 'PPL',
};

function leagueCode(leagueId: number): string | undefined {
  return LEAGUE_CODE_MAP[leagueId];
}

function cleanTeamName(name: string): string {
  // API-Football returns full names like "Manchester United" -- keep them as-is
  return name;
}

// ---------------------------------------------------------------------------
// fetchApiFootballHighlights
// ---------------------------------------------------------------------------

export async function fetchApiFootballHighlights(
  window: TimeWindow,
  opts: ApiFootballOptions,
): Promise<Highlight[]> {
  const result = await fetchApiFootballData(window, opts);
  return result.highlights;
}

// ---------------------------------------------------------------------------
// fetchApiFootballData
// ---------------------------------------------------------------------------

export async function fetchApiFootballData(
  window: TimeWindow,
  opts: ApiFootballOptions,
): Promise<ApiFootballData> {
  if (!opts.apiKey) return { highlights: [], matchDetails: [] };

  // Collect dates in window
  const dates: string[] = [];
  const d = new Date(window.from);
  d.setUTCHours(0, 0, 0, 0);
  const endDate = new Date(window.to);
  endDate.setUTCHours(23, 59, 59, 999);

  while (d <= endDate) {
    dates.push(d.toISOString().split('T')[0]);
    d.setUTCDate(d.getUTCDate() + 1);
  }

  // Fetch fixture lists for all dates
  const allFixtures: any[] = [];
  for (const dateStr of dates) {
    const fixtures = await fetchFixturesForDate(dateStr, opts);
    allFixtures.push(...fixtures);
  }

  // Filter to interesting leagues
  const interesting = allFixtures.filter((f: any) =>
    INTERESTING_LEAGUE_IDS.has(f.league.id),
  );
  console.log(
    `[api-football] ${allFixtures.length} total fixtures, ${interesting.length} in tracked leagues`,
  );

  // Sort by total goals descending to prioritize exciting matches for detail fetching
  interesting.sort((a: any, b: any) => {
    const goalsA = (a.goals.home ?? 0) + (a.goals.away ?? 0);
    const goalsB = (b.goals.home ?? 0) + (b.goals.away ?? 0);
    return goalsB - goalsA;
  });

  // Fetch detail (events + stats) for matches, respecting quota
  const highlights: Highlight[] = [];
  const matchDetails: MatchDetail[] = [];

  for (const f of interesting) {
    const fixtureId = f.fixture.id as number;
    const homeTeam = cleanTeamName(f.teams.home.name);
    const awayTeam = cleanTeamName(f.teams.away.name);
    const date = (f.fixture.date as string).split('T')[0];
    const totalGoals = (f.goals.home ?? 0) + (f.goals.away ?? 0);
    const lCode = leagueCode(f.league.id);

    const h: Highlight = {
      id: `apifb-${homeTeam.toLowerCase().replace(/\s+/g, '-')}-${awayTeam.toLowerCase().replace(/\s+/g, '-')}-${date}`,
      title: `${homeTeam} ${f.goals.home ?? '?'} - ${f.goals.away ?? '?'} ${awayTeam}`,
      homeTeam,
      awayTeam,
      homeScore: f.goals.home ?? undefined,
      awayScore: f.goals.away ?? undefined,
      league: f.league.name,
      leagueCode: lCode,
      thumbnailUrl: f.teams.home.logo,
      publishedAt: f.fixture.date,
      source: 'api-football',
    };

    // Only fetch detail if we have quota and the match had goals (or is top league)
    let detail: FixtureDetail | null = null;
    if (
      dailyRequestCount < 85 &&
      (totalGoals >= 1 || [39, 2, 3].includes(f.league.id))
    ) {
      detail = await fetchFixtureDetail(fixtureId, opts);
      if (detail) {
        // Build a richer title with scorers
        const goalEvents = detail.events.filter((e) => e.type === 'goal');
        if (goalEvents.length > 0) {
          const scorerSummary = goalEvents
            .map((e) => `${e.player} ${e.minute}'`)
            .join(', ');
          h.title = `${homeTeam} ${f.goals.home} - ${f.goals.away} ${awayTeam} (${scorerSummary})`;
        }
      }
    }

    highlights.push(h);

    // Build a MatchResult with events/stats for the matches table
    matchDetails.push({
      id: `apifb-match-${fixtureId}`,
      homeTeam,
      awayTeam,
      homeScore: f.goals.home ?? 0,
      awayScore: f.goals.away ?? 0,
      competition: f.league.name,
      competitionCode: lCode || '',
      status: f.fixture.status.short === 'FT' ? 'FINISHED' : f.fixture.status.short,
      utcDate: f.fixture.date,
      events: detail?.events,
      statistics: detail?.statistics,
    });
  }

  console.log(
    `[api-football] Returning ${highlights.length} highlights, ${matchDetails.length} match details (quota: ${dailyRequestCount}/100)`,
  );
  return { highlights, matchDetails };
}
