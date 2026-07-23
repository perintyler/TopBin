import { getDb } from './core.js';
import type { FootystatsRawInput, FbrefRawInput } from './types.js';

export function insertFootystatsRaw(data: FootystatsRawInput): number {
  const result = getDb().prepare(`
    INSERT INTO footystats_raw (url, match_id, page_type, league_slug, home_team, away_team, content)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(url, match_id) DO UPDATE SET
      content = excluded.content,
      scraped_at = datetime('now'),
      processed = 0
  `).run(
    data.url, data.matchId ?? null, data.pageType,
    data.leagueSlug ?? null, data.homeTeam ?? null, data.awayTeam ?? null,
    data.content
  );
  return Number(result.lastInsertRowid);
}

export function getScrapedMatchIds(): Set<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = getDb().prepare(`
    SELECT DISTINCT match_id FROM footystats_raw
    WHERE match_id IS NOT NULL AND scraped_at >= datetime('now', '-7 days')
  `).all() as any[];
  return new Set(rows.map(r => r.match_id));
}

export function getH2HCache(homeSlug: string, awaySlug: string): unknown {
  // Try exact match in both orderings
  for (const key of [`h2h_cache:${homeSlug}-vs-${awaySlug}`, `h2h_cache:${awaySlug}-vs-${homeSlug}`]) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const row = getDb().prepare(`
      SELECT content FROM footystats_raw
      WHERE url = ? AND page_type = 'h2h_match_ids'
      ORDER BY scraped_at DESC LIMIT 1
    `).get(key) as any;
    if (row) {
      try { return JSON.parse(row.content); } catch { /* continue */ }
    }
  }

  // Fuzzy: strip -fc/-afc suffixes and search by LIKE
  const homeBase = homeSlug.replace(/-(fc|afc)$/, '');
  const awayBase = awaySlug.replace(/-(fc|afc)$/, '');
  if (homeBase.length >= 4 && awayBase.length >= 4) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const row = getDb().prepare(`
      SELECT content FROM footystats_raw
      WHERE page_type = 'h2h_match_ids'
        AND ((url LIKE ? AND url LIKE ?) OR (url LIKE ? AND url LIKE ?))
      ORDER BY scraped_at DESC LIMIT 1
    `).get(`%${homeBase}%`, `%${awayBase}%`, `%${awayBase}%`, `%${homeBase}%`) as any;
    if (row) {
      try { return JSON.parse(row.content); } catch { /* ignore */ }
    }
  }

  return null;
}

export function setH2HCache(homeSlug: string, awaySlug: string, data: unknown): void {
  const cacheKey = `h2h_cache:${homeSlug}-vs-${awaySlug}`;
  insertFootystatsRaw({
    url: cacheKey,
    pageType: 'h2h_match_ids',
    homeTeam: homeSlug,
    awayTeam: awaySlug,
    content: JSON.stringify(data),
  });
}

export function getUnprocessedFootystatsRaw(limit: number = 50): Array<{
  id: number;
  url: string;
  matchId: string | null;
  pageType: string;
  leagueSlug: string | null;
  homeTeam: string | null;
  awayTeam: string | null;
  content: string;
}> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = getDb().prepare(`
    SELECT id, url, match_id, page_type, league_slug, home_team, away_team, content
    FROM footystats_raw
    WHERE processed = 0 AND page_type = 'match'
    ORDER BY scraped_at DESC LIMIT ?
  `).all(limit) as any[];
  return rows.map(r => ({
    id: r.id,
    url: r.url,
    matchId: r.match_id,
    pageType: r.page_type,
    leagueSlug: r.league_slug,
    homeTeam: r.home_team,
    awayTeam: r.away_team,
    content: r.content,
  }));
}

export function markFootystatsProcessed(id: number): void {
  getDb().prepare('UPDATE footystats_raw SET processed = 1 WHERE id = ?').run(id);
}

export function getFootystatsRawCount(): { total: number; matches: number; leagues: number } {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const total = (getDb().prepare('SELECT COUNT(*) as count FROM footystats_raw').get() as any).count;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const matches = (getDb().prepare("SELECT COUNT(*) as count FROM footystats_raw WHERE page_type = 'match'").get() as any).count;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const leagues = (getDb().prepare("SELECT COUNT(*) as count FROM footystats_raw WHERE page_type = 'league'").get() as any).count;
  return { total, matches, leagues };
}

export function insertFbrefRaw(data: FbrefRawInput): number {
  const result = getDb().prepare(`
    INSERT INTO fbref_raw (url, match_id, page_type, competition_code, home_team, away_team, content)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(url, match_id) DO UPDATE SET
      content = excluded.content,
      scraped_at = datetime('now'),
      processed = 0
  `).run(
    data.url, data.matchId ?? null, data.pageType,
    data.competitionCode ?? null, data.homeTeam ?? null, data.awayTeam ?? null,
    data.content
  );
  return Number(result.lastInsertRowid);
}

export function markFbrefProcessed(id: number): void {
  getDb().prepare('UPDATE fbref_raw SET processed = 1 WHERE id = ?').run(id);
}

export function getFbrefScheduleCache(competitionCode: string): string | null {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const row = getDb().prepare(`
    SELECT content FROM fbref_raw
    WHERE page_type = 'schedule' AND competition_code = ?
      AND scraped_at >= datetime('now', '-24 hours')
    ORDER BY scraped_at DESC LIMIT 1
  `).get(competitionCode) as any;
  return row?.content ?? null;
}

export function getFbrefRawCount(): { total: number; matchReports: number; schedules: number } {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const total = (getDb().prepare('SELECT COUNT(*) as count FROM fbref_raw').get() as any).count;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const matchReports = (getDb().prepare("SELECT COUNT(*) as count FROM fbref_raw WHERE page_type = 'match_report'").get() as any).count;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const schedules = (getDb().prepare("SELECT COUNT(*) as count FROM fbref_raw WHERE page_type = 'schedule'").get() as any).count;
  return { total, matchReports, schedules };
}
