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
  corners?: NumPair;
  fouls?: NumPair;
  saves?: NumPair;
}

export interface MatchDetail {
  events: MatchEvent[];
  statistics: MatchStatistics;
}

export interface MappedMatch {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
  competition: string;
  competitionCode: string;
  matchday: number;
  status: string;
  utcDate: string;
}

export interface MatchScore {
  homeTeam: string;
  awayTeam: string;
  date: string;
  homeScore: number;
  awayScore: number;
}

export interface FootballDataOptions {
  apiKey: string;
}

// ---------------------------------------------------------------------------
// Constants & caches
// ---------------------------------------------------------------------------

const API_BASE = 'https://api.football-data.org/v4';

const cache = new TTLCache<MappedMatch[]>(10 * 60 * 1000); // 10 min
const detailCache = new TTLCache<MatchDetail>(24 * 60 * 60 * 1000); // 24h

// ---------------------------------------------------------------------------
// Rate limit: max 10 req/min
// ---------------------------------------------------------------------------

let requestTimestamps: number[] = [];

function checkRateLimit(): boolean {
  const now = Date.now();
  requestTimestamps = requestTimestamps.filter((t) => now - t < 60_000);
  if (requestTimestamps.length >= 10) return false;
  requestTimestamps.push(now);
  return true;
}

// ---------------------------------------------------------------------------
// mapMatch helper
// ---------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */
function mapMatch(m: any): MappedMatch {
  return {
    id: `fd-${m.id}`,
    homeTeam: m.homeTeam?.shortName || m.homeTeam?.name || 'Unknown',
    awayTeam: m.awayTeam?.shortName || m.awayTeam?.name || 'Unknown',
    homeScore: m.score?.fullTime?.home ?? 0,
    awayScore: m.score?.fullTime?.away ?? 0,
    competition: m.competition?.name || 'Unknown',
    competitionCode: m.competition?.code || '',
    matchday: m.matchday,
    status: m.status,
    utcDate: m.utcDate,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ---------------------------------------------------------------------------
// defaultTimeWindow
// ---------------------------------------------------------------------------

export function defaultTimeWindow(hours: number = 24): TimeWindow {
  return {
    from: new Date(Date.now() - hours * 60 * 60 * 1000),
    to: new Date(),
  };
}

// ---------------------------------------------------------------------------
// fetchMatches
// ---------------------------------------------------------------------------

export async function fetchMatches(
  competitionCode: string | undefined,
  window: TimeWindow | undefined,
  opts: FootballDataOptions,
): Promise<MappedMatch[]> {
  if (!opts.apiKey) return [];

  const w = window || defaultTimeWindow(7 * 24);
  const cacheKey = `${competitionCode || 'all'}-${w.from.toISOString()}-${w.to.toISOString()}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  if (!checkRateLimit()) {
    console.warn('[football-data] Rate limit reached, returning empty');
    return [];
  }

  const dateFrom = w.from.toISOString().split('T')[0];
  const dateTo = w.to.toISOString().split('T')[0];

  let url: string;
  if (competitionCode) {
    url = `${API_BASE}/competitions/${competitionCode}/matches?dateFrom=${dateFrom}&dateTo=${dateTo}&status=FINISHED`;
  } else {
    url = `${API_BASE}/matches?dateFrom=${dateFrom}&dateTo=${dateTo}&status=FINISHED`;
  }

  const res = await fetch(url, {
    headers: { 'X-Auth-Token': opts.apiKey },
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    throw new Error(`football-data.org error: ${res.status}`);
  }

  const data = (await res.json()) as { matches?: unknown[] };
  const matches = ((data.matches || []) as any[]).map(mapMatch);
  cache.set(cacheKey, matches);
  return matches;
}

// ---------------------------------------------------------------------------
// fetchRecentMatchScores
// ---------------------------------------------------------------------------

export async function fetchRecentMatchScores(
  window: TimeWindow | undefined,
  opts: FootballDataOptions,
): Promise<MatchScore[]> {
  const matches = await fetchMatches(undefined, window, opts);
  return matches.map((m) => ({
    homeTeam: m.homeTeam,
    awayTeam: m.awayTeam,
    date: m.utcDate.split('T')[0],
    homeScore: m.homeScore,
    awayScore: m.awayScore,
  }));
}

// ---------------------------------------------------------------------------
// fetchMatchDetail
// ---------------------------------------------------------------------------

export async function fetchMatchDetail(
  fdMatchId: number,
  opts: FootballDataOptions,
): Promise<MatchDetail | null> {
  if (!opts.apiKey) return null;

  const cacheKey = `detail-${fdMatchId}`;
  const cached = detailCache.get(cacheKey);
  if (cached) return cached;

  if (!checkRateLimit()) {
    console.warn('[football-data] Rate limit reached, skipping detail fetch');
    return null;
  }

  const res = await fetch(`${API_BASE}/matches/${fdMatchId}`, {
    headers: { 'X-Auth-Token': opts.apiKey },
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    console.error(`[football-data] Match detail ${fdMatchId}: ${res.status}`);
    return null;
  }

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const m = (await res.json()) as any;

  const events: MatchEvent[] = [];

  // Goals
  for (const g of m.goals || []) {
    events.push({
      type: 'goal',
      minute: g.minute,
      extraMinute: g.injuryTime ?? undefined,
      team: g.team.name,
      player: g.scorer?.name || 'Unknown',
      assist: g.assist?.name ?? undefined,
      detail:
        g.type === 'PENALTY'
          ? 'Penalty'
          : g.type === 'OWN'
            ? 'Own Goal'
            : 'Normal Goal',
    });
  }

  // Bookings
  for (const b of m.bookings || []) {
    events.push({
      type: 'card',
      minute: b.minute,
      team: b.team.name,
      player: b.player.name,
      detail:
        b.card === 'YELLOW'
          ? 'Yellow Card'
          : b.card === 'RED'
            ? 'Red Card'
            : 'Yellow Card',
    });
  }

  // Substitutions
  for (const s of m.substitutions || []) {
    events.push({
      type: 'subst',
      minute: s.minute,
      team: s.team.name,
      player: s.playerIn.name,
      detail: `Replaces ${s.playerOut.name}`,
    });
  }

  // Sort by minute
  events.sort((a, b) => a.minute - b.minute);

  // Statistics
  const homeStats = m.homeTeam?.statistics;
  const awayStats = m.awayTeam?.statistics;
  const statistics: MatchStatistics = {};

  if (homeStats && awayStats) {
    if (homeStats.ball_possession != null) {
      statistics.possession = {
        home: `${homeStats.ball_possession}%`,
        away: `${awayStats.ball_possession}%`,
      };
    }
    if (homeStats.shots_on_goal != null) {
      statistics.shotsOnGoal = {
        home: homeStats.shots_on_goal,
        away: awayStats.shots_on_goal ?? 0,
      };
    }
    if (homeStats.shots != null) {
      statistics.shotsTotal = {
        home: homeStats.shots,
        away: awayStats.shots ?? 0,
      };
    }
    if (homeStats.corner_kicks != null) {
      statistics.corners = {
        home: homeStats.corner_kicks,
        away: awayStats.corner_kicks ?? 0,
      };
    }
    if (homeStats.fouls != null) {
      statistics.fouls = {
        home: homeStats.fouls,
        away: awayStats.fouls ?? 0,
      };
    }
    if (homeStats.saves != null) {
      statistics.saves = {
        home: homeStats.saves,
        away: awayStats.saves ?? 0,
      };
    }
  }
  /* eslint-enable @typescript-eslint/no-explicit-any */

  const result: MatchDetail = { events, statistics };
  detailCache.set(cacheKey, result);
  return result;
}
