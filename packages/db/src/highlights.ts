import { getDb, withTransaction, parseDurationToSeconds, uniqueMatchSlug } from './core.js';
import { matchIdFromHighlight } from '@topbin/matching';
import { queueHighlightUpsertById } from './outbox.js';
import type { Highlight, HighlightInput, HighlightQueryOpts, HighlightRow, HighlightWithMatchRow } from './types.js';

export function rowToHighlight(row: HighlightRow): Highlight {
  return {
    id: row.id,
    matchSlug: row.match_slug,
    title: row.title,
    homeTeam: row.home_team,
    awayTeam: row.away_team,
    homeScore: row.home_score,
    awayScore: row.away_score,
    league: row.league,
    leagueCode: row.league_code,
    videoUrl: row.video_url,
    videoEmbed: row.video_embed,
    thumbnailUrl: row.thumbnail_url,
    matchDate: row.match_date,
    matchKey: row.match_key,
    publishedAt: row.published_at,
    source: row.source,
    watched: row.watched === 1,
    liked: row.liked === 1,
  };
}

export function upsertHighlight(h: HighlightInput, rawJson?: string | null, importId?: number | null): 'inserted' | 'updated' {
  return withTransaction(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const existing = getDb().prepare('SELECT id FROM highlights WHERE id = ?').get(h.id) as any;
    const matchKey = matchIdFromHighlight({
      homeTeam: h.homeTeam,
      awayTeam: h.awayTeam,
      matchDate: h.matchDate ?? undefined,
      publishedAt: h.publishedAt,
      league: h.league,
      leagueCode: h.leagueCode ?? undefined,
    }) ?? null;
    if (existing) {
      const durSecs = h.durationSeconds ?? parseDurationToSeconds(h.duration);
      getDb().prepare(`
        UPDATE highlights SET
          title = ?, source_account = COALESCE(?, source_account),
          home_team = ?, away_team = ?,
          home_score = COALESCE(?, home_score),
          away_score = COALESCE(?, away_score),
          league = ?, league_code = ?,
          video_url = ?, video_embed = ?, thumbnail_url = ?,
          published_at = ?, match_date = COALESCE(?, match_date),
          match_key = COALESCE(?, match_key),
          duration_seconds = COALESCE(?, duration_seconds),
          raw_json = COALESCE(?, raw_json),
          import_id = COALESCE(?, import_id)
        WHERE id = ?
      `).run(
        h.title, h.sourceAccount ?? null, h.homeTeam, h.awayTeam,
        h.homeScore ?? null, h.awayScore ?? null,
        h.league, h.leagueCode ?? null,
        h.videoUrl ?? null, h.videoEmbed ?? null, h.thumbnailUrl ?? null,
        h.publishedAt, h.matchDate ?? null,
        matchKey,
        durSecs ?? null,
        rawJson ?? null,
        importId ?? null,
        h.id
      );
      queueHighlightUpsertById(h.id);
      return 'updated';
    }
    const matchDate = h.matchDate ?? h.publishedAt?.split('T')[0] ?? null;
    const matchSlug = uniqueMatchSlug();
    const durSecs = h.durationSeconds ?? parseDurationToSeconds(h.duration);
    getDb().prepare(`
      INSERT INTO highlights (id, match_slug, source, source_account, title, home_team, away_team, home_score, away_score, league, league_code, video_url, video_embed, thumbnail_url, published_at, match_date, match_key, duration_seconds, raw_json, import_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      h.id, matchSlug, h.source, h.sourceAccount ?? null, h.title, h.homeTeam, h.awayTeam,
      h.homeScore ?? null, h.awayScore ?? null,
      h.league, h.leagueCode ?? null,
      h.videoUrl ?? null, h.videoEmbed ?? null, h.thumbnailUrl ?? null,
      h.publishedAt, matchDate, matchKey,
      durSecs ?? null,
      rawJson ?? null,
      importId ?? null
    );
    queueHighlightUpsertById(h.id);
    return 'inserted';
  });
}

export function upsertHighlights(highlights: HighlightInput[], source: string, rawJson?: string | null, importId?: number | null): { inserted: number; updated: number } {
  let inserted = 0;
  let updated = 0;
  for (const h of highlights) {
    const result = upsertHighlight(h, rawJson, importId);
    if (result === 'inserted') inserted++;
    else updated++;
  }
  return { inserted, updated };
}

export function getHighlightByMatchSlug(matchSlug: string): Highlight | undefined {
  const row = getDb().prepare('SELECT * FROM highlights WHERE match_slug = ?').get(matchSlug) as HighlightRow | undefined;
  return row ? rowToHighlight(row) : undefined;
}

export function getHighlights(opts?: HighlightQueryOpts): Highlight[] {
  let sql = 'SELECT * FROM highlights';
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (opts?.requireVideo) {
    conditions.push("video_url IS NOT NULL AND video_url != ''");
  }
  if (opts?.requireScore) {
    conditions.push('home_score IS NOT NULL AND away_score IS NOT NULL AND home_score >= 0 AND away_score >= 0');
  }
  if (opts?.league) {
    conditions.push('LOWER(league) LIKE ?');
    params.push(`%${opts.league.toLowerCase()}%`);
  }
  if (opts?.since) {
    conditions.push('published_at >= ?');
    params.push(opts.since);
  }
  if (conditions.length) {
    sql += ' WHERE ' + conditions.join(' AND ');
  }
  sql += ' ORDER BY COALESCE(match_date, DATE(published_at)) DESC, published_at DESC';
  if (opts?.limit) {
    sql += ' LIMIT ?';
    params.push(opts.limit);
  }

  const rows = getDb().prepare(sql).all(...params as any[]) as unknown as HighlightRow[];
  return rows.map(rowToHighlight);
}

export function getHighlightsWithMatchData(opts?: HighlightQueryOpts): Array<Highlight & { match?: {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
  competition: string;
  competitionCode: string;
  matchday: number | null;
  status: string;
  utcDate: string;
  events?: unknown;
  statistics?: unknown;
} }> {
  let sql = `
    SELECT h.*,
           m.id as m_id, m.home_team as m_home_team, m.away_team as m_away_team,
           m.home_score as m_home_score, m.away_score as m_away_score,
           m.competition as m_competition, m.competition_code as m_competition_code,
           m.matchday as m_matchday, m.status as m_status, m.utc_date as m_utc_date,
           m.events as m_events, m.statistics as m_statistics
    FROM highlights h
    LEFT JOIN matches m ON h.match_key IS NOT NULL AND h.match_key = m.match_key
  `;
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (opts?.requireVideo) {
    conditions.push("h.video_url IS NOT NULL AND h.video_url != ''");
  }
  if (opts?.requireScore) {
    conditions.push('h.home_score IS NOT NULL AND h.away_score IS NOT NULL AND h.home_score >= 0 AND h.away_score >= 0');
  }
  if (opts?.league) {
    conditions.push('LOWER(h.league) LIKE ?');
    params.push(`%${opts.league.toLowerCase()}%`);
  }
  if (opts?.since) {
    conditions.push('h.published_at >= ?');
    params.push(opts.since);
  }
  if (conditions.length) {
    sql += ' WHERE ' + conditions.join(' AND ');
  }
  sql += ' ORDER BY COALESCE(h.match_date, DATE(h.published_at)) DESC, h.published_at DESC';
  if (opts?.limit) {
    sql += ' LIMIT ?';
    params.push(opts.limit);
  }

  const rows = getDb().prepare(sql).all(...params as any[]) as unknown as HighlightWithMatchRow[];
  return rows.map(row => {
    const highlight = rowToHighlight(row);
    let match: {
      id: string;
      homeTeam: string;
      awayTeam: string;
      homeScore: number;
      awayScore: number;
      competition: string;
      competitionCode: string;
      matchday: number | null;
      status: string;
      utcDate: string;
      events?: unknown;
      statistics?: unknown;
    } | undefined;
    if (row.m_id) {
      let events: unknown;
      let statistics: unknown;
      try { if (row.m_events) events = JSON.parse(row.m_events); } catch { /* ignore */ }
      try { if (row.m_statistics) statistics = JSON.parse(row.m_statistics); } catch { /* ignore */ }
      match = {
        id: row.m_id,
        homeTeam: row.m_home_team!,
        awayTeam: row.m_away_team!,
        homeScore: row.m_home_score!,
        awayScore: row.m_away_score!,
        competition: row.m_competition!,
        competitionCode: row.m_competition_code!,
        matchday: row.m_matchday ?? null,
        status: row.m_status!,
        utcDate: row.m_utc_date!,
        events,
        statistics,
      };
    }
    return { ...highlight, match };
  });
}

export function markHighlightWatched(id: string): void {
  getDb().prepare('UPDATE highlights SET watched = 1 WHERE id = ?').run(id);
}

export function getWatchedIds(): string[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = getDb().prepare('SELECT id FROM highlights WHERE watched = 1').all() as any[];
  return rows.map(r => r.id);
}

export function clearWatched(): void {
  getDb().prepare('UPDATE highlights SET watched = 0 WHERE watched = 1').run();
}

export function toggleHighlightLiked(id: string): boolean {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const row = getDb().prepare('SELECT liked FROM highlights WHERE id = ?').get(id) as any;
  const newVal = row && row.liked ? 0 : 1;
  getDb().prepare('UPDATE highlights SET liked = ? WHERE id = ?').run(newVal, id);
  return newVal === 1;
}

export function getLikedIds(): string[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = getDb().prepare('SELECT id FROM highlights WHERE liked = 1').all() as any[];
  return rows.map(r => r.id);
}

export function updateVideoEmbed(id: string, videoEmbed: string): void {
  withTransaction(() => {
    getDb().prepare('UPDATE highlights SET video_embed = ? WHERE id = ?').run(videoEmbed, id);
    queueHighlightUpsertById(id);
  });
}

export function fixBrokenEspnVideos(): { fixed: number } {
  return withTransaction(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const broken = getDb().prepare(`SELECT id, video_url FROM highlights WHERE source = 'espn' AND video_url LIKE '%/motion/wsc/%'`).all() as any[];
    for (const row of broken) {
      const espnVideoId = row.id.replace('espn-', '');
      const embed = `<iframe src="https://www.espn.com/watch/syndicatedplayer/_/id/${espnVideoId}" allow="autoplay; encrypted-media" style="width:100%;height:100%;border:none;"></iframe>`;
      getDb().prepare('UPDATE highlights SET video_url = NULL, video_embed = ? WHERE id = ?').run(embed, row.id);
      queueHighlightUpsertById(row.id);
    }
    return { fixed: broken.length };
  });
}

export function getHighlightsBySource(source: string): Array<{
  id: string;
  homeTeam: string;
  awayTeam: string;
  publishedAt: string;
  videoEmbed: string | null;
  videoUrl: string | null;
}> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = getDb().prepare(`SELECT id, home_team, away_team, published_at, video_embed, video_url FROM highlights WHERE source = ?`).all(source) as any[];
  return rows.map((r) => ({
    id: r.id,
    homeTeam: r.home_team,
    awayTeam: r.away_team,
    publishedAt: r.published_at,
    videoEmbed: r.video_embed,
    videoUrl: r.video_url,
  }));
}

export function getScorebatHighlights(): Array<{
  id: string;
  homeTeam: string;
  awayTeam: string;
  publishedAt: string;
  videoEmbed: string | null;
}> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = getDb().prepare(`SELECT id, home_team, away_team, published_at, video_embed FROM highlights WHERE video_embed LIKE '%scorebat%'`).all() as any[];
  return rows.map((r) => ({
    id: r.id,
    homeTeam: r.home_team,
    awayTeam: r.away_team,
    publishedAt: r.published_at,
    videoEmbed: r.video_embed,
  }));
}
