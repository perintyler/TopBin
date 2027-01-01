import { rankPlays } from './plays.js';
import { toCamel, attachMatch, fetchMatchStatsBatch } from './helpers.js';

export interface PopResult {
  highlights: Record<string, unknown>[];
  bucket: string;
  reset?: boolean;
}

export class HighlightQueue {
  private static readonly BATCH_SIZE = 16;
  private static readonly CANDIDATE_LIMIT = 96;
  private static readonly MAX_AGE_DAYS = 14;
  // Search results and official uploads share a source. Don't boost every Short.
  private static readonly SOURCE_WEIGHT_SQL = `CASE h.source
    WHEN 'espn' THEN 1.6
    WHEN 'reddit' THEN 1.3
    WHEN 'youtube' THEN 1.2
    WHEN 'twitter' THEN 0.9
    WHEN 'youtube-shorts' THEN 0.7
    WHEN 'scorebat' THEN 0.6
    ELSE 1.0
  END`;

  private static readonly BASE_CLAUSES = [
    "lower(trim(h.home_team)) NOT IN ('', 'unknown')",
    "lower(trim(h.away_team)) NOT IN ('', 'unknown')",
    "trim(h.match_key) != ''",
    "(length(trim(h.video_embed)) > 0 OR length(trim(h.video_url)) > 0)",
    "h.video_dead = 0",
    "COALESCE(h.content_type, 'highlight') = 'highlight'",
    "m.status IN ('FINISHED', 'IN_PLAY', 'PAUSED', 'LIVE')",
    `julianday('now') - julianday(m.utc_date) BETWEEN 0 AND ${HighlightQueue.MAX_AGE_DAYS}`,
    "(h.duration_seconds IS NULL OR h.duration_seconds >= 3)",
    "(h.source != 'youtube' OR h.duration_seconds IS NULL OR h.duration_seconds <= 900)",
    "(h.source != 'youtube-shorts' OR h.duration_seconds IS NULL OR h.duration_seconds <= 180)",
    "NOT (h.source = 'scorebat' AND COALESCE(h.video_url, '') LIKE '%scorebat.com/%-live-stream%' AND COALESCE(trim(h.video_embed), '') = '')",
    // Club timelines include pre-match promos tagged to the upcoming fixture.
    "(h.source != 'twitter' OR julianday(h.published_at) >= julianday(m.utc_date))",
  ];

  private static isMatchFootage(row: Record<string, unknown>): boolean {
    const title = String(row.title ?? '').replace(/https?:\/\/\S+/gi, '');
    if (/^highlight from @|\b(?:simulation|gameplay|pes 2\d+|ea\s*fc\d*|ps5|watch\s*along|live stream|press conference|preview|predictions?|training|post[- ]match|throwback|on this day|last time out|years? ago|podcast|reacts?|reactions?|pixel recap|top plays of|best of|interview|highlights? show)\b/i.test(title)) return false;
    if (!['youtube', 'youtube-shorts', 'twitter'].includes(String(row.source))) return true;
    // Require an action cue. Substring matches like "Gol" in "Goldbridge" leak commentary.
    return /\b(?:highlights?|go+a+l+s?|go+l+(?:es|s|azo)?|sav(?:e[sd]?|ing)|assists?|penalt(?:y|ies)|red card|free kick|resumen|resumo|moments|momentos|sintesi|zusammenfassung|parada|but de|tor des|all angles|scores|scored|equalis(?:er|es)|winner|finish(?:es)?|from the spot|header|volley|strike|screamer)\b|résumé/i.test(title);
  }

  constructor(private db: D1Database, private userId: number, private fresh = false, private leagues: string[] = [], private country?: string) {}

  private availableInRegion(row: Record<string, unknown>): boolean {
    if (!this.country || typeof row.raw_json !== 'string' || !String(row.source).startsWith('youtube')) return true;
    try {
      const limits = JSON.parse(row.raw_json)?.regionRestriction;
      if (Array.isArray(limits?.allowed) && !limits.allowed.includes(this.country)) return false;
      return !limits?.blocked?.includes(this.country);
    } catch {
      // Older imports may contain unrelated or malformed provider metadata.
      return true;
    }
  }

  /** Returns a SQL clause + params for league filtering, or null if no filter. */
  private leagueFilter(): { clause: string; params: string[] } | null {
    if (this.leagues.length === 0) return null;
    const placeholders = this.leagues.map(() => '?').join(', ');
    return { clause: `COALESCE(NULLIF(h.league_code, 'null'), m.competition_code) IN (${placeholders})`, params: [...this.leagues] };
  }

  /** Swipe feed. Only short, direct match footage promoted by the collector or reviewed backfill. */
  async popPlays(exclude: string[] = [], signals = new Map<string, number>(), continueReplay = false): Promise<PopResult | null> {
    const league = this.leagueFilter();
    const params = [this.fresh ? null : this.userId, JSON.stringify(exclude), ...(league?.params ?? [])];
    const sql = `
      SELECT h.*, m.utc_date AS match_date, m.events, m.competition, m.competition_code,
        m.matchday, m.status AS match_status, m.home_score AS final_home, m.away_score AS final_away,
        s.narrative AS story_narrative, s.key_moments AS story_key_moments,
        s.player_highlights AS story_player_highlights, COALESCE(ui.liked,0) AS liked,
        COALESCE(ui.watched_count,0) AS watch_count, COALESCE(ui.watched,0) AS previously_seen, 0 AS watched, 0 AS disliked
      FROM highlights h
      JOIN matches m ON m.match_key = h.match_key
      LEFT JOIN stories s ON s.match_key = m.match_key
      LEFT JOIN user_interactions ui ON ui.highlight_id = h.id AND ui.user_id = ?
      WHERE h.content_type = 'play' AND h.video_dead = 0
        AND h.duration_seconds BETWEEN 8 AND 60
        AND h.source IN ('twitter','espn') AND h.video_url LIKE 'https://%'
        AND (h.video_url LIKE '%.mp4%' OR h.video_url LIKE '%.m3u8%')
        AND m.status IN ('FINISHED','LIVE','IN_PLAY','PAUSED')
        AND julianday('now') - julianday(m.utc_date) BETWEEN 0 AND 30
        AND COALESCE(ui.disliked,0) = 0
        AND h.id NOT IN (SELECT value FROM json_each(?))
        ${league ? 'AND ' + league.clause : ''}
      ORDER BY previously_seen, COALESCE(ui.watched_count,0),
        CAST((julianday('now') - julianday(m.utc_date)) / 3 AS INTEGER),
        CASE WHEN h.video_url LIKE '%x1920/%' OR h.video_url LIKE '%x1350/%'
          OR h.video_url LIKE '%x1280/%' OR h.video_url LIKE '%x900/%' THEN 0 ELSE 1 END,
        CASE WHEN h.duration_seconds BETWEEN 12 AND 40 THEN 0 ELSE 1 END, RANDOM()
      LIMIT 160`;
    const { results } = await this.db.prepare(sql).bind(...params).all();
    // Only recycle on a new visit. Never refill a swipe session with watched cards.
    const replay = results[0]?.previously_seen === 1;
    if (replay && exclude.length && !continueReplay) return null;
    const pool = rankPlays(results.filter(row => Boolean(row.previously_seen) === replay), signals);
    const selected: Record<string, unknown>[] = [];
    const seen = new Set<unknown>();
    const videos = new Set<unknown>();
    for (const row of pool) {
      if (seen.has(row.match_key) || videos.has(row.video_url)) continue;
      seen.add(row.match_key);
      videos.add(row.video_url);
      row.home_score = row.final_home ?? row.home_score;
      row.away_score = row.final_away ?? row.away_score;
      delete row.final_home;
      delete row.final_away;
      delete row.previously_seen;
      selected.push(row);
      if (selected.length === HighlightQueue.BATCH_SIZE) break;
    }
    if (!selected.length) return null;
    return { highlights: await this.hydrateWithStats(selected), bucket: replay ? 'plays-replay' : 'plays' };
  }

  async pop(): Promise<PopResult | null> {
    const unseen = await this.selectBatch(false);
    if (unseen || this.fresh) return unseen;
    return this.selectBatch(true);
  }

  /** Pop a single highlight (for legacy endpoint). */
  async popOne(): Promise<{ highlight: Record<string, unknown> | null; bucket?: string }> {
    const result = await this.pop();
    if (!result || result.highlights.length === 0) return { highlight: null };
    return { highlight: result.highlights[0], bucket: result.bucket };
  }

  /** Stories are optional metadata. A story outage must never bury today's matches. */
  private async selectBatch(replay: boolean): Promise<PopResult | null> {
    const clauses = [...HighlightQueue.BASE_CLAUSES];
    const params: (string | number)[] = [];
    if (!this.fresh) {
      params.push(this.userId);
      clauses.push('COALESCE(ui.disliked, 0) = 0');
      clauses.push(`COALESCE(ui.watched, 0) = ${replay ? 1 : 0}`);
    }
    const lf = this.leagueFilter();
    if (lf) { clauses.push(lf.clause); params.push(...lf.params); }

    const age = "julianday('now') - julianday(m.utc_date)";
    const query = `
      SELECT h.*, m.utc_date as match_date, m.events, m.competition, m.competition_code, m.matchday, m.status as match_status,
        s.narrative as story_narrative, s.key_moments as story_key_moments, s.player_highlights as story_player_highlights,
        0 as watched, ${this.fresh ? '0' : 'COALESCE(ui.liked, 0)'} as liked, 0 as disliked
      FROM highlights h
      INNER JOIN matches m ON h.match_key = m.match_key
      LEFT JOIN stories s ON m.match_key = s.match_key
      ${this.fresh ? '' : 'LEFT JOIN user_interactions ui ON ui.highlight_id = h.id AND ui.user_id = ?'}
      WHERE ${clauses.join(' AND ')}
      ORDER BY ${replay ? 'COALESCE(ui.watched_count, 0) ASC,' : ''}
        CASE WHEN ${age} <= 3 THEN 0 WHEN ${age} <= 7 THEN 1 ELSE 2 END,
        CASE WHEN h.source IN ('youtube', 'espn') AND h.duration_seconds >= 60 THEN 0 ELSE 1 END,
        ABS(RANDOM()) * ${HighlightQueue.SOURCE_WEIGHT_SQL} / (1.0 + (${age}) * 2.5) DESC
      LIMIT ${HighlightQueue.CANDIDATE_LIMIT}`;

    const { results } = await this.db.prepare(query).bind(...params).all();
    const candidates = results.filter(row => HighlightQueue.isMatchFootage(row) && this.availableInRegion(row));
    for (const row of candidates) {
      if (!row.league_code || row.league_code === 'null') row.league_code = row.competition_code;
    }
    const rows = this.applyDiversity(candidates);
    if (!rows.length) return null;
    const highlights = await this.hydrateWithStats(rows);
    if (replay) return { highlights, bucket: 'least-watched', reset: true };
    return { highlights, bucket: rows.some(row => row.story_narrative) ? 'weighted' : 'unenriched' };
  }

  /**
   * Apply diversity constraints to a ranked candidate pool:
   * - Max 1 clip per match_key
   * - Adaptive per-league cap (unfiltered: max 2; single-league filter: full batch)
   * Returns at most BATCH_SIZE rows.
   */
  private applyDiversity(rows: Record<string, unknown>[]): Record<string, unknown>[] {
    const maxPerLeague = this.leagues.length === 1
      ? HighlightQueue.BATCH_SIZE
      : this.leagues.length > 1
        ? Math.max(3, Math.ceil(HighlightQueue.BATCH_SIZE / this.leagues.length) + 1)
        : 2;
    const leagueCounts = new Map<string, number>();
    const seenMatches = new Set<string>();
    const sourceCounts = new Map<string, number>();
    const deferred: Record<string, unknown>[] = [];
    const selected: Record<string, unknown>[] = [];
    // Count only selected clips. Reconsider overflow if there aren't enough alternatives.
    for (const pool of [rows, deferred]) {
      for (const row of pool) {
        if (selected.length >= HighlightQueue.BATCH_SIZE) return selected;
        const source = row.source === 'youtube-shorts' ? 'youtube' : String(row.source);
        const count = sourceCounts.get(source) ?? 0;
        if (pool === rows && count >= HighlightQueue.BATCH_SIZE / 2) {
          deferred.push(row);
          continue;
        }
        const league = row.league_code as string;
        const matchKey = row.match_key as string;
        if (matchKey && seenMatches.has(matchKey)) continue;
        if (league && (leagueCounts.get(league) ?? 0) >= maxPerLeague) continue;
        if (matchKey) seenMatches.add(matchKey);
        if (league) leagueCounts.set(league, (leagueCounts.get(league) ?? 0) + 1);
        selected.push(row);
        sourceCounts.set(source, count + 1);
      }
    }
    return selected;
  }

  /** Safely parse JSON arrays from DB columns without crashing feed rendering. */
  private static safeJsonParse(raw: unknown): unknown[] {
    if (typeof raw !== 'string' || !raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  /** Enrich raw DB rows with match stats and story data. */
  private hydrate(results: Record<string, unknown>[]): Record<string, unknown>[] {
    // fetchMatchStatsBatch is async but we need sync hydration —
    // call this after awaiting the batch fetch
    return results.map(row => {
      const h = toCamel(row);
      if (h.storyNarrative) {
        h.story = {
          narrative: h.storyNarrative,
          keyMoments: HighlightQueue.safeJsonParse(h.storyKeyMoments),
          playerHighlights: HighlightQueue.safeJsonParse(h.storyPlayerHighlights),
        };
        delete h.storyNarrative;
        delete h.storyKeyMoments;
        delete h.storyPlayerHighlights;
      }
      return h;
    });
  }

  /** Hydrate with async match stats fetch. */
  private async hydrateWithStats(results: Record<string, unknown>[]): Promise<Record<string, unknown>[]> {
    const matchKeys = [...new Set(results.map(r => r.match_key as string).filter(Boolean))];
    const statsMap = await fetchMatchStatsBatch(this.db, matchKeys);
    const highlights = this.hydrate(results);
    for (const h of highlights) {
      attachMatch(h, statsMap.get(h.matchKey as string) ?? null);
    }
    return highlights;
  }
}
