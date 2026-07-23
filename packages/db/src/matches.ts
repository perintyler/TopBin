import { getDb, withTransaction } from './core.js';
import { matchIdFromMatch, canonicalMatchId, normalizeTeamName } from '@topbin/matching';
import { queueMatchUpsertById } from './outbox.js';
import type { Match, MatchInput, MatchQueryOpts, MatchRow } from './types.js';

export function rowToMatch(row: MatchRow): Match {
  let events: unknown;
  let statistics: unknown;
  try { if (row.events) events = JSON.parse(row.events); } catch { /* ignore */ }
  try { if (row.statistics) statistics = JSON.parse(row.statistics); } catch { /* ignore */ }
  return {
    id: row.id,
    homeTeam: row.home_team,
    awayTeam: row.away_team,
    homeScore: row.home_score,
    awayScore: row.away_score,
    competition: row.competition,
    competitionCode: row.competition_code,
    matchday: row.matchday,
    status: row.status,
    utcDate: row.utc_date,
    events,
    statistics,
  };
}

export function upsertMatch(m: MatchInput, importId?: number | null): void {
  withTransaction(() => {
    const eventsJson = m.events ? JSON.stringify(m.events) : null;
    const statsJson = m.statistics ? JSON.stringify(m.statistics) : null;
    const matchKey = matchIdFromMatch(m);
    getDb().prepare(`
      INSERT INTO matches (id, home_team, away_team, home_score, away_score, competition, competition_code, matchday, status, utc_date, events, statistics, match_key, import_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        home_score = excluded.home_score,
        away_score = excluded.away_score,
        status = excluded.status,
        events = COALESCE(excluded.events, events),
        statistics = COALESCE(excluded.statistics, statistics),
        match_key = COALESCE(excluded.match_key, match_key),
        import_id = COALESCE(excluded.import_id, import_id),
        fetched_at = datetime('now')
    `).run(
      m.id, m.homeTeam, m.awayTeam, m.homeScore, m.awayScore,
      m.competition, m.competitionCode, m.matchday ?? null,
      m.status, m.utcDate, eventsJson, statsJson, matchKey, importId ?? null
    );
    queueMatchUpsertById(m.id);
  });
}

export function findMatchByKey(matchKey: string): Match | undefined {
  const row = getDb().prepare('SELECT * FROM matches WHERE match_key = ? LIMIT 1').get(matchKey) as MatchRow | undefined;
  return row ? rowToMatch(row) : undefined;
}

export function findMatchByTeams(homeTeam: string, awayTeam: string, date: string, leagueCode?: string): Match | undefined {
  // Try match_key lookup first (deterministic, fast)
  if (leagueCode) {
    const key = canonicalMatchId(homeTeam, awayTeam, date, leagueCode);
    const exact = findMatchByKey(key);
    if (exact) return exact;
  }

  // Try computing match_key with inferred league code for +/-1 day
  const d = new Date(date + 'T12:00:00Z');
  const dayBefore = new Date(d.getTime() - 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const dayAfter = new Date(d.getTime() + 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  // Try match_key with normalized names across +/-1 day window
  const nh = normalizeTeamName(homeTeam);
  const na = normalizeTeamName(awayTeam);
  const keyRows = getDb().prepare(`
    SELECT * FROM matches WHERE match_key IS NOT NULL
      AND match_key LIKE '%:' || ? || ':' || ? || ':%'
      AND utc_date >= ? AND utc_date <= ?
    ORDER BY utc_date DESC LIMIT 1
  `).all(nh, na, `${dayBefore}T00:00:00`, `${dayAfter}T23:59:59`) as unknown as MatchRow[];
  if (keyRows.length) return rowToMatch(keyRows[0]);

  // Fall back to fuzzy LIKE matching
  const dateStart = `${dayBefore}T00:00:00`;
  const dateEnd = `${dayAfter}T23:59:59`;
  const rows = getDb().prepare(`
    SELECT * FROM matches
    WHERE (LOWER(home_team) LIKE ? OR ? LIKE '%' || LOWER(home_team) || '%')
      AND (LOWER(away_team) LIKE ? OR ? LIKE '%' || LOWER(away_team) || '%')
      AND utc_date >= ? AND utc_date < ?
    ORDER BY utc_date DESC LIMIT 1
  `).all(
    `%${homeTeam.toLowerCase()}%`, homeTeam.toLowerCase(),
    `%${awayTeam.toLowerCase()}%`, awayTeam.toLowerCase(),
    dateStart, dateEnd
  ) as unknown as MatchRow[];
  return rows.length ? rowToMatch(rows[0]) : undefined;
}

export function findRecentMatchByTeams(homeTeam: string, awayTeam: string, daysBack: number = 14, homeScore?: number, awayScore?: number): Match | undefined {
  const hasScore = homeScore !== undefined && awayScore !== undefined;

  // Try match_key lookup first (normalized names, any competition)
  const nh = normalizeTeamName(homeTeam);
  const na = normalizeTeamName(awayTeam);
  const keyRows = getDb().prepare(`
    SELECT * FROM matches WHERE match_key IS NOT NULL
      AND match_key LIKE '%:' || ? || ':' || ? || ':%'
      AND utc_date >= datetime('now', '-' || ? || ' days')
      ${hasScore ? 'AND home_score = ? AND away_score = ?' : ''}
    ORDER BY utc_date DESC LIMIT 1
  `).all(nh, na, daysBack, ...(hasScore ? [homeScore, awayScore] : [])) as unknown as MatchRow[];
  if (keyRows.length) return rowToMatch(keyRows[0]);

  // Fallback to fuzzy LIKE matching
  const rows = getDb().prepare(`
    SELECT * FROM matches
    WHERE LOWER(home_team) LIKE ? AND LOWER(away_team) LIKE ?
      AND utc_date >= datetime('now', '-' || ? || ' days')
      ${hasScore ? 'AND home_score = ? AND away_score = ?' : ''}
    ORDER BY utc_date DESC LIMIT 1
  `).all(
    `%${homeTeam.toLowerCase()}%`, `%${awayTeam.toLowerCase()}%`,
    daysBack,
    ...(hasScore ? [homeScore, awayScore] : [])
  ) as unknown as MatchRow[];
  if (rows.length) return rowToMatch(rows[0]);

  // Try with normalized names as LIKE patterns
  if (nh !== homeTeam.toLowerCase() || na !== awayTeam.toLowerCase()) {
    const rows2 = getDb().prepare(`
      SELECT * FROM matches
      WHERE LOWER(home_team) LIKE ? AND LOWER(away_team) LIKE ?
        AND utc_date >= datetime('now', '-' || ? || ' days')
        ${hasScore ? 'AND home_score = ? AND away_score = ?' : ''}
      ORDER BY utc_date DESC LIMIT 1
    `).all(
      `%${nh}%`, `%${na}%`,
      daysBack,
      ...(hasScore ? [homeScore, awayScore] : [])
    ) as unknown as MatchRow[];
    if (rows2.length) return rowToMatch(rows2[0]);
  }

  return undefined;
}

export function getRecentFinishedMatches(limit: number = 50): Array<{
  id: string;
  homeTeam: string;
  awayTeam: string;
  utcDate: string;
  competitionCode: string;
  homeScore?: number;
  awayScore?: number;
}> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = getDb().prepare(`
    SELECT id, home_team, away_team, utc_date, competition_code, home_score, away_score FROM matches
    WHERE status = 'FINISHED'
    ORDER BY utc_date DESC LIMIT ?
  `).all(limit) as any[];
  return rows.map((r) => ({
    id: r.id,
    homeTeam: r.home_team,
    awayTeam: r.away_team,
    utcDate: r.utc_date,
    competitionCode: r.competition_code,
    ...(r.home_score != null && { homeScore: Number(r.home_score) }),
    ...(r.away_score != null && { awayScore: Number(r.away_score) }),
  }));
}

export function getMatchesMissingYouTubeHighlight(limit: number = 30, source: string = 'youtube'): Match[] {
  const rows = getDb().prepare(`
    SELECT m.* FROM matches m
    WHERE m.status = 'FINISHED'
      AND m.utc_date >= datetime('now', '-7 days')
      AND NOT EXISTS (
        SELECT 1 FROM highlights h
        WHERE h.source = ? AND h.match_key = m.match_key AND m.match_key IS NOT NULL
      )
    ORDER BY m.utc_date DESC LIMIT ?
  `).all(source, limit) as unknown as MatchRow[];
  return rows.map(rowToMatch).filter((m): m is Match => m !== undefined);
}

export function getMatchesMissingStats(limit: number = 50): Array<{
  id: string;
  homeTeam: string;
  awayTeam: string;
  utcDate: string;
}> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = getDb().prepare(`
    SELECT id, home_team, away_team, utc_date FROM matches
    WHERE (events IS NULL OR events = '[]' OR events = 'null')
       OR (statistics IS NULL OR statistics = '{}' OR statistics = 'null')
    ORDER BY utc_date DESC LIMIT ?
  `).all(limit) as any[];
  return rows.map((r) => ({
    id: r.id,
    homeTeam: r.home_team,
    awayTeam: r.away_team,
    utcDate: r.utc_date,
  }));
}

export function getMatchesMissingStatsWithComp(limit: number = 50): Array<{
  id: string;
  homeTeam: string;
  awayTeam: string;
  utcDate: string;
  competitionCode: string;
  homeScore?: number;
  awayScore?: number;
}> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = getDb().prepare(`
    SELECT id, home_team, away_team, utc_date, competition_code, home_score, away_score FROM matches
    WHERE status = 'FINISHED'
      AND ((events IS NULL OR events = '[]' OR events = 'null')
        OR (statistics IS NULL OR statistics = '{}' OR statistics = 'null'))
    ORDER BY utc_date DESC LIMIT ?
  `).all(limit) as any[];
  return rows.map((r) => ({
    id: r.id,
    homeTeam: r.home_team,
    awayTeam: r.away_team,
    utcDate: r.utc_date,
    competitionCode: r.competition_code,
    ...(r.home_score != null && { homeScore: Number(r.home_score) }),
    ...(r.away_score != null && { awayScore: Number(r.away_score) }),
  }));
}

export function getMatchesWithSparseStats(limit: number = 50): Array<{
  id: string;
  homeTeam: string;
  awayTeam: string;
  utcDate: string;
  competitionCode: string;
  homeScore?: number;
  awayScore?: number;
}> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = getDb().prepare(`
    SELECT id, home_team, away_team, utc_date, competition_code, home_score, away_score FROM matches
    WHERE status = 'FINISHED'
      AND statistics IS NOT NULL AND statistics != '{}' AND statistics != 'null'
      AND (statistics NOT LIKE '%shotsOffTarget%' OR statistics NOT LIKE '%cards%')
    ORDER BY utc_date DESC LIMIT ?
  `).all(limit) as any[];
  return rows.map((r) => ({
    id: r.id,
    homeTeam: r.home_team,
    awayTeam: r.away_team,
    utcDate: r.utc_date,
    competitionCode: r.competition_code,
    ...(r.home_score != null && { homeScore: Number(r.home_score) }),
    ...(r.away_score != null && { awayScore: Number(r.away_score) }),
  }));
}

export function updateMatchStats(id: string, events: unknown, statistics: unknown, importId?: number | null): void {
  withTransaction(() => {
    getDb().prepare(
      `UPDATE matches SET events = ?, statistics = ?, import_id = COALESCE(?, import_id), fetched_at = datetime('now') WHERE id = ?`
    ).run(JSON.stringify(events), JSON.stringify(statistics), importId ?? null, id);
    queueMatchUpsertById(id);
  });
}

export function getMatches(opts?: MatchQueryOpts): Match[] {
  let sql = 'SELECT * FROM matches';
  const params: unknown[] = [];
  if (opts?.competition) {
    sql += ' WHERE competition_code = ?';
    params.push(opts.competition);
  }
  sql += ' ORDER BY utc_date DESC';
  if (opts?.limit) {
    sql += ' LIMIT ?';
    params.push(opts.limit);
  }
  const rows = getDb().prepare(sql).all(...params as any[]) as unknown as MatchRow[];
  return rows.map(rowToMatch);
}
