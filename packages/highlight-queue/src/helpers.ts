// Map match_stats.stat_type → frontend key expected by StatsOverlay
export const STAT_KEY_MAP: Record<string, string> = {
  possession: 'possession',
  shots_total: 'shotsTotal',
  shots_on_target: 'shotsOnGoal',
  xg: 'xG',
  corners: 'corners',
  fouls: 'fouls',
  offsides: 'offsides',
  passes_total: 'passes',
  passes: 'passes',
  saves: 'saves',
};

export function buildStatsObject(
  rows: Array<{ stat_type: string; team: string; value_decimal: number | null; value_int: number | null; value_text: string | null }>
): Record<string, { home: unknown; away: unknown }> {
  const stats: Record<string, { home: unknown; away: unknown }> = {};
  for (const row of rows) {
    const key = STAT_KEY_MAP[row.stat_type];
    if (!key) continue;
    if (!stats[key]) stats[key] = { home: null, away: null };
    let value: unknown = row.value_decimal ?? row.value_int ?? row.value_text;
    // Possession is stored as 0-1 decimal, convert to percentage string
    if (key === 'possession' && typeof value === 'number' && value <= 1) {
      value = Math.round(value * 100) + '%';
    }
    stats[key][row.team as 'home' | 'away'] = value;
  }
  return stats;
}

export async function fetchMatchStats(db: D1Database, matchKey: string): Promise<Record<string, { home: unknown; away: unknown }>> {
  const { results } = await db
    .prepare('SELECT stat_type, team, value_decimal, value_int, value_text FROM match_stats WHERE match_key = ?')
    .bind(matchKey)
    .all();
  return buildStatsObject(results as any[]);
}

export async function fetchMatchStatsBatch(db: D1Database, matchKeys: string[]): Promise<Map<string, Record<string, { home: unknown; away: unknown }>>> {
  const map = new Map<string, Record<string, { home: unknown; away: unknown }>>();
  if (matchKeys.length === 0) return map;
  const placeholders = matchKeys.map(() => '?').join(',');
  const { results } = await db
    .prepare(`SELECT match_key, stat_type, team, value_decimal, value_int, value_text FROM match_stats WHERE match_key IN (${placeholders})`)
    .bind(...matchKeys)
    .all();
  const grouped = new Map<string, any[]>();
  for (const row of results) {
    const mk = (row as any).match_key;
    if (!grouped.has(mk)) grouped.set(mk, []);
    grouped.get(mk)!.push(row);
  }
  for (const [mk, rows] of grouped) {
    map.set(mk, buildStatsObject(rows));
  }
  return map;
}

export function attachMatch(h: Record<string, unknown>, statistics?: Record<string, unknown> | null): void {
  let events = null;
  try { if (h.events && typeof h.events === 'string') events = JSON.parse(h.events as string); } catch {}

  if (h.events !== undefined || h.competition !== undefined || statistics) {
    h.match = {
      events, statistics: statistics || null,
      competition: h.competition, competitionCode: h.competitionCode,
      matchday: h.matchday, matchStatus: h.matchStatus,
      homeTeam: h.homeTeam, awayTeam: h.awayTeam,
      homeScore: h.homeScore, awayScore: h.awayScore,
    };
  }
  delete h.events; delete h.competition;
  delete h.competitionCode; delete h.matchday; delete h.matchStatus;
}

export function toCamel(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(row)) {
    const camel = key.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    out[camel] = row[key];
  }
  if (out.contentType === 'play' && typeof out.rawJson === 'string') {
    try {
      const media = JSON.parse(out.rawJson)?.playback;
      const valid = (url: unknown) => typeof url === 'string' && /^https:\/\/video\.twimg\.com\/[^?#]+\.mp4(?:\?|$)/.test(url);
      if (valid(media?.mobile)) out.videoUrl = media.mobile;
      if (valid(media?.high)) out.originalUrl = media.high;
      if (valid(media?.low)) out.lowUrl = media.low;
    } catch { /* Legacy rows can still play their direct URL. */ }
    delete out.rawJson;
  }
  return out;
}
