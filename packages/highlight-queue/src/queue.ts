import { toCamel, attachMatch, fetchMatchStatsBatch } from './helpers.js';

export interface PopResult {
  highlights: Record<string, unknown>[];
  bucket: string;
  reset?: boolean;
}

export class HighlightQueue {
  private static readonly BATCH_SIZE = 16;
  private static readonly CANDIDATE_LIMIT = 40;
  private static readonly DECAY_FACTOR = 8.0;
  private static readonly SOURCE_BOOST_REDDIT = 1.5;
  private static readonly SOURCE_BOOST_TWITTER = 1.5;
  // Primary age window. If it yields no results, the query retries without a cutoff.
  private static readonly AGE_CUTOFF_DAYS = 7;
  private static readonly AGE_CUTOFF_FALLBACK_DAYS = 30;

  private static readonly BASE_CLAUSES = [
    "h.home_team != 'Unknown'",
    "h.away_team != 'Unknown'",
    "h.match_key IS NOT NULL",
    "h.match_key != ''",
    "(h.video_embed IS NOT NULL OR h.video_url IS NOT NULL)",
    "h.video_dead = 0",
    "s.narrative IS NOT NULL",
    "(h.duration_seconds IS NULL OR h.duration_seconds >= 3)",
    "(h.source != 'youtube' OR h.duration_seconds IS NULL OR h.duration_seconds <= 600)",
  ];

  constructor(private db: D1Database, private userId: number, private fresh = false, private leagues: string[] = []) {}

  /** Returns a SQL clause + params for league filtering, or null if no filter. */
  private leagueFilter(): { clause: string; params: string[] } | null {
    if (this.leagues.length === 0) return null;
    const placeholders = this.leagues.map(() => '?').join(', ');
    return { clause: `h.league_code IN (${placeholders})`, params: [...this.leagues] };
  }

  /** Pop next batch of highlights using weighted-random time decay. */
  async pop(): Promise<PopResult | null> {
    // Primary: unwatched highlights, weighted by recency
    let result = await this.popWeighted();
    // Second: unwatched highlights without stories (no match or no story)
    if (!result) result = await this.popUnenriched();
    // Last resort: least-watched (not disliked), for when everything's been seen
    if (!result) {
      result = await this.popLeastWatched();
      if (result) result.reset = true;
    }
    return result;
  }

  /** Pop a single highlight (for legacy endpoint). */
  async popOne(): Promise<{ highlight: Record<string, unknown> | null; bucket?: string }> {
    const result = await this.pop();
    if (!result || result.highlights.length === 0) return { highlight: null };
    return { highlight: result.highlights[0], bucket: result.bucket };
  }

  /** Unwatched + undisliked highlights, ordered by recency-weighted random with source boost. */
  private async popWeighted(): Promise<PopResult | null> {
    const clauses = [...HighlightQueue.BASE_CLAUSES];
    // uiJoin ? comes first in SQL (FROM clause), so userId must be first in params.
    const params: (string | number)[] = this.fresh ? [] : [this.userId];

    const lf = this.leagueFilter();
    if (lf) { clauses.push(lf.clause); params.push(...lf.params); }

    if (!this.fresh) {
      // Exclude watched
      clauses.push(`NOT EXISTS (
        SELECT 1 FROM user_interactions
        WHERE highlight_id = h.id AND user_id = ? AND watched = 1
      )`);
      params.push(this.userId);

      // Exclude disliked
      clauses.push(`NOT EXISTS (
        SELECT 1 FROM user_interactions
        WHERE highlight_id = h.id AND user_id = ? AND disliked = 1
      )`);
      params.push(this.userId);
    }

    // Time-decay weighted random with source boost:
    //   score = RANDOM() * source_boost / (1 + days_old * DECAY_FACTOR)
    // Linear decay at 8.0x: today ~1.0, 1d ~0.11, 3d ~0.04, 7d ~0.017
    // Reddit/Twitter get 1.5x boost for community-curated quality.
    const uiJoin = this.fresh
      ? ''
      : `LEFT JOIN user_interactions ui ON ui.highlight_id = h.id AND ui.user_id = ?`;

    const buildQuery = (ageCutoff: number) => `
      SELECT h.*, m.utc_date as match_date, m.events, m.competition, m.competition_code, m.matchday, m.status as match_status,
        s.narrative as story_narrative, s.key_moments as story_key_moments, s.player_highlights as story_player_highlights,
        0 as watched, 0 as liked, 0 as disliked
      FROM highlights h
      INNER JOIN matches m ON h.match_key = m.match_key
      INNER JOIN stories s ON m.match_key = s.match_key
      ${uiJoin}
      WHERE ${clauses.join(' AND ')}
        AND julianday('now') - julianday(m.utc_date) <= ${ageCutoff}
      ORDER BY ABS(RANDOM())
        * CASE h.source WHEN 'reddit' THEN ${HighlightQueue.SOURCE_BOOST_REDDIT} WHEN 'twitter' THEN ${HighlightQueue.SOURCE_BOOST_TWITTER} ELSE 1.0 END
        / (1.0 + MAX(julianday('now') - julianday(m.utc_date), 0) * ${HighlightQueue.DECAY_FACTOR})
      DESC
      LIMIT ${HighlightQueue.CANDIDATE_LIMIT}`;

    // Try primary 7-day window first; fall back to 30-day if empty
    let { results } = await this.db.prepare(buildQuery(HighlightQueue.AGE_CUTOFF_DAYS)).bind(...params).all();
    if (results.length === 0) {
      ({ results } = await this.db.prepare(buildQuery(HighlightQueue.AGE_CUTOFF_FALLBACK_DAYS)).bind(...params).all());
    }

    if (results.length === 0) return null;
    const diverse = this.applyDiversity(results);
    return { highlights: await this.hydrateWithStats(diverse), bucket: 'weighted' };
  }

  /** Unwatched highlights without full enrichment (no story/match). Fallback before recycling. */
  private async popUnenriched(): Promise<PopResult | null> {
    const baseClauses = [
      "h.home_team != 'Unknown'",
      "h.away_team != 'Unknown'",
      "(h.video_embed IS NOT NULL OR h.video_url IS NOT NULL)",
      "h.video_dead = 0",
      // Exclude anything already served by popWeighted (has story)
      "(s.narrative IS NULL)",
      "(h.duration_seconds IS NULL OR h.duration_seconds >= 3)",
    ];
    // uiJoin ? comes first in SQL (FROM clause), so userId must be first in params.
    const params: (string | number)[] = this.fresh ? [] : [this.userId];

    const lf = this.leagueFilter();
    if (lf) { baseClauses.push(lf.clause); params.push(...lf.params); }

    if (!this.fresh) {

      // Exclude watched
      baseClauses.push(`NOT EXISTS (
        SELECT 1 FROM user_interactions
        WHERE highlight_id = h.id AND user_id = ? AND watched = 1
      )`);
      params.push(this.userId);

      // Exclude disliked
      baseClauses.push(`NOT EXISTS (
        SELECT 1 FROM user_interactions
        WHERE highlight_id = h.id AND user_id = ? AND disliked = 1
      )`);
      params.push(this.userId);
    }

    const uiJoin = this.fresh
      ? ''
      : `LEFT JOIN user_interactions ui ON ui.highlight_id = h.id AND ui.user_id = ?`;
    const query = `
      SELECT h.*, m.utc_date as match_date, m.events, m.competition, m.competition_code, m.matchday, m.status as match_status,
        NULL as story_narrative, NULL as story_key_moments, NULL as story_player_highlights,
        0 as watched, 0 as liked, 0 as disliked
      FROM highlights h
      LEFT JOIN matches m ON h.match_key = m.match_key
      LEFT JOIN stories s ON m.match_key = s.match_key
      ${uiJoin}
      WHERE ${baseClauses.join(' AND ')}
      AND julianday('now') - julianday(COALESCE(m.utc_date, h.published_at)) <= ${HighlightQueue.AGE_CUTOFF_FALLBACK_DAYS}
      ORDER BY ABS(RANDOM())
        * CASE h.source WHEN 'reddit' THEN ${HighlightQueue.SOURCE_BOOST_REDDIT} WHEN 'twitter' THEN ${HighlightQueue.SOURCE_BOOST_TWITTER} ELSE 1.0 END
        / (1.0 + MAX(julianday('now') - julianday(COALESCE(m.utc_date, h.published_at)), 0) * ${HighlightQueue.DECAY_FACTOR})
      DESC
      LIMIT ${HighlightQueue.CANDIDATE_LIMIT}`;

    const { results } = await this.db.prepare(query).bind(...params).all();
    if (results.length === 0) return null;
    const diverse = this.applyDiversity(results);
    return { highlights: await this.hydrateWithStats(diverse), bucket: 'unenriched' };
  }

  /** Least-watched fallback — everything seen, resurface least-watched content. */
  private async popLeastWatched(): Promise<PopResult | null> {
    // Fresh mode should never reach here, but if it does just return null
    // (popWeighted with no exclusions will always have results)
    if (this.fresh) return null;

    const clauses = [...HighlightQueue.BASE_CLAUSES];
    const params: (string | number)[] = [this.userId];

    const lf = this.leagueFilter();
    if (lf) { clauses.push(lf.clause); params.push(...lf.params); }

    // Exclude disliked only
    clauses.push(`NOT EXISTS (
      SELECT 1 FROM user_interactions
      WHERE highlight_id = h.id AND user_id = ? AND disliked = 1
    )`);
    params.push(this.userId);

    const query = `
      SELECT h.*, m.utc_date as match_date, m.events, m.competition, m.competition_code, m.matchday, m.status as match_status,
        s.narrative as story_narrative, s.key_moments as story_key_moments, s.player_highlights as story_player_highlights,
        0 as watched, COALESCE(ui.liked, 0) as liked, 0 as disliked
      FROM highlights h
      INNER JOIN matches m ON h.match_key = m.match_key
      INNER JOIN stories s ON m.match_key = s.match_key
      LEFT JOIN user_interactions ui ON ui.highlight_id = h.id AND ui.user_id = ?
      WHERE ${clauses.join(' AND ')}
      ORDER BY COALESCE(ui.watched_count, 0) ASC, RANDOM()
      LIMIT ${HighlightQueue.BATCH_SIZE}`;

    const { results } = await this.db.prepare(query).bind(...params).all();
    if (results.length === 0) return null;
    return { highlights: await this.hydrateWithStats(results), bucket: 'least-watched' };
  }

  /**
   * Apply diversity constraints to a ranked candidate pool:
   * - Max 1 clip per match_key
   * - Max 2 clips per league_code
   * Returns at most BATCH_SIZE rows.
   */
  private applyDiversity(rows: Record<string, unknown>[]): Record<string, unknown>[] {
    const leagueCounts = new Map<string, number>();
    const seenMatches = new Set<string>();
    const selected: Record<string, unknown>[] = [];
    for (const row of rows) {
      if (selected.length >= HighlightQueue.BATCH_SIZE) break;
      const league = row.league_code as string;
      const matchKey = row.match_key as string;
      if (matchKey && seenMatches.has(matchKey)) continue;
      if (league && (leagueCounts.get(league) ?? 0) >= 2) continue;
      if (matchKey) seenMatches.add(matchKey);
      if (league) leagueCounts.set(league, (leagueCounts.get(league) ?? 0) + 1);
      selected.push(row);
    }
    return selected;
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
          keyMoments: h.storyKeyMoments ? JSON.parse(h.storyKeyMoments as string) : [],
          playerHighlights: h.storyPlayerHighlights ? JSON.parse(h.storyPlayerHighlights as string) : [],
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
