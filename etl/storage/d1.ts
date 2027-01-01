// etl/storage/d1.ts
// D1 storage client for loading transformed ETL data

import { Match } from '../types/match';
import { Stat } from '../types/stat';
import { Highlight } from '../types/highlight';
import { logger } from '@topbin/observability';

/**
 * Source priority for events/statistics merge.
 * Lower index = higher priority.
 */
const SOURCE_PRIORITY = ['fotmob', 'sofascore', 'espn'];

/**
 * Check if new source should overwrite existing source.
 * Returns true if new source has equal or higher priority than existing.
 */
export function checkSourcePriority(existingSource: string, newSource: string): boolean {
  const existingIdx = SOURCE_PRIORITY.indexOf(existingSource);
  const newIdx = SOURCE_PRIORITY.indexOf(newSource);

  // Unknown new source never overwrites
  if (newIdx === -1) return false;
  // Unknown existing source always gets overwritten
  if (existingIdx === -1) return true;
  // Lower index = higher priority — overwrite if new is equal or higher priority
  return newIdx <= existingIdx;
}

export class D1Storage {
  constructor(private db: D1Database) {}

  /**
   * Create a new import record
   */
  async createImport(trigger: string): Promise<number> {
    const result = await this.db
      .prepare('INSERT INTO imports (started_at, trigger) VALUES (datetime(\'now\'), ?) RETURNING id')
      .bind(trigger)
      .first<{ id: number }>();

    return result?.id ?? 0;
  }

  /**
   * Complete an import record
   */
  async completeImport(importId: number, summary?: string): Promise<void> {
    await this.db
      .prepare('UPDATE imports SET completed_at = datetime(\'now\'), summary = ? WHERE id = ?')
      .bind(summary ?? '', importId)
      .run();
  }

  /**
   * Insert or update matches (batched)
   */
  async insertMatches(matches: Match[], importId: number): Promise<void> {
    if (matches.length === 0) return;

    const stmts = matches.map((match) => {
      const id = `${match.match_key}-${Date.now()}`;
      return this.db
        .prepare(`
          INSERT INTO matches (
            id, match_key, home_team, away_team, home_score, away_score,
            competition, competition_code, status, utc_date, fetched_at, import_id
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)
          ON CONFLICT(match_key) DO UPDATE SET
            home_score = excluded.home_score,
            away_score = excluded.away_score,
            status = excluded.status,
            fetched_at = datetime('now'),
            import_id = excluded.import_id
        `)
        .bind(
          id,
          match.match_key,
          match.home_team,
          match.away_team,
          match.home_score,
          match.away_score,
          match.competition,
          match.competition_code,
          match.status,
          match.utc_date,
          importId
        );
    });

    // D1 batch limit is ~100 statements, chunk if needed
    for (let i = 0; i < stmts.length; i += 100) {
      await this.db.batch(stmts.slice(i, i + 100));
    }
  }

  /**
   * Insert match stats with conflict resolution (batched with preloaded priorities)
   *
   * When multiple sources provide the same stat, we use priority-based resolution:
   * 1. Check stat_types.preferred_sources for the stat type
   * 2. Compare priority of existing source vs new source
   * 3. Keep the value from the higher-priority source
   */
  async insertStats(stats: Stat[], importId: number): Promise<void> {
    if (stats.length === 0) return;

    // Preload all stat type priorities in one query
    const priorityMap = await this.loadStatPriorities();

    // Fetch all existing stats for this match in one query
    const matchKey = stats[0].match_key;
    const { results: existingRows } = await this.db
      .prepare('SELECT stat_type, team, source FROM match_stats WHERE match_key = ?')
      .bind(matchKey)
      .all<{ stat_type: string; team: string; source: string }>();

    const existingMap = new Map<string, string>();
    for (const row of existingRows) {
      existingMap.set(`${row.stat_type}:${row.team}`, row.source);
    }

    const insertStmts: D1PreparedStatement[] = [];
    const updateStmts: D1PreparedStatement[] = [];

    for (const stat of stats) {
      const key = `${stat.stat_type}:${stat.team}`;
      const existingSource = existingMap.get(key);

      if (existingSource) {
        const shouldUpdate = this.checkStatPriority(
          priorityMap, stat.stat_type, existingSource, stat.source
        );
        if (!shouldUpdate) continue;

        updateStmts.push(
          this.db
            .prepare(`
              UPDATE match_stats
              SET value_decimal = ?, value_int = ?, value_text = ?,
                  unit = ?, source = ?, confidence = ?, fetched_at = datetime('now'), import_id = ?
              WHERE match_key = ? AND stat_type = ? AND team = ?
            `)
            .bind(
              stat.value_decimal ?? null,
              stat.value_int ?? null,
              stat.value_text ?? null,
              stat.unit,
              stat.source,
              stat.confidence ?? 1.0,
              importId,
              stat.match_key,
              stat.stat_type,
              stat.team
            )
        );
        // Update the map so subsequent stats in this batch see the new source
        existingMap.set(key, stat.source);
      } else {
        insertStmts.push(
          this.db
            .prepare(`
              INSERT INTO match_stats (
                match_key, stat_type, team, value_decimal, value_int, value_text,
                unit, source, confidence, fetched_at, import_id
              )
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)
            `)
            .bind(
              stat.match_key,
              stat.stat_type,
              stat.team,
              stat.value_decimal ?? null,
              stat.value_int ?? null,
              stat.value_text ?? null,
              stat.unit,
              stat.source,
              stat.confidence ?? 1.0,
              importId
            )
        );
        existingMap.set(key, stat.source);
      }
    }

    const allStmts = [...insertStmts, ...updateStmts];
    for (let i = 0; i < allStmts.length; i += 100) {
      await this.db.batch(allStmts.slice(i, i + 100));
    }
  }

  /**
   * Preload all stat type priorities from stat_types table
   */
  private async loadStatPriorities(): Promise<Map<string, string[]>> {
    const { results } = await this.db
      .prepare('SELECT stat_type, preferred_sources FROM stat_types')
      .all<{ stat_type: string; preferred_sources: string }>();

    const map = new Map<string, string[]>();
    for (const row of results) {
      if (row.preferred_sources) {
        try {
          map.set(row.stat_type, JSON.parse(row.preferred_sources));
        } catch {
          // Skip malformed entries
        }
      }
    }
    return map;
  }

  /**
   * Check priority using preloaded map (no DB query)
   */
  private checkStatPriority(
    priorityMap: Map<string, string[]>,
    statType: string,
    existingSource: string,
    newSource: string
  ): boolean {
    const preferredSources = priorityMap.get(statType);
    if (!preferredSources) return false;

    const existingPriority = preferredSources.indexOf(existingSource);
    const newPriority = preferredSources.indexOf(newSource);

    if (newPriority === -1) return false;
    if (existingPriority === -1) return true;

    return newPriority < existingPriority;
  }

  /**
   * Generate a unique match slug for a highlight
   */
  private generateMatchSlug(h: Highlight): string {
    const home = h.home_team.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-');
    const away = h.away_team.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-');
    const date = h.published_at?.split('T')[0] || new Date().toISOString().split('T')[0];
    const uuid = crypto.randomUUID().replace(/-/g, '').substring(0, 12);
    return `${home}-vs-${away}-${date}-${uuid}`;
  }

  /**
   * Upsert highlights with stable IDs (e.g. YouTube highlights), batched
   */
  async upsertHighlights(highlights: Highlight[], importId: number): Promise<{ inserted: number; updated: number }> {
    if (highlights.length === 0) return { inserted: 0, updated: 0 };

    // Check which IDs already exist
    const ids = highlights.map(h => h.youtube_id ?? `${h.source}-${crypto.randomUUID()}`);
    const existingIds = new Set<string>();

    // Query existing IDs in batches
    for (let i = 0; i < ids.length; i += 50) {
      const chunk = ids.slice(i, i + 50);
      const placeholders = chunk.map(() => '?').join(',');
      const { results } = await this.db
        .prepare(`SELECT id FROM highlights WHERE id IN (${placeholders})`)
        .bind(...chunk)
        .all<{ id: string }>();
      for (const row of results) existingIds.add(row.id);
    }

    const stmts: D1PreparedStatement[] = [];
    let inserted = 0;
    let updated = 0;

    for (let idx = 0; idx < highlights.length; idx++) {
      const h = highlights[idx];
      const id = ids[idx];
      const matchSlug = this.generateMatchSlug(h);
      const uuid = crypto.randomUUID();

      const isUpdate = existingIds.has(id);
      if (isUpdate) updated++;
      else inserted++;

      stmts.push(
        this.db
          .prepare(`
            INSERT INTO highlights (
              id, uuid, match_slug, source, source_account, title, home_team, away_team, home_score, away_score,
              league, league_code, video_url, video_embed, thumbnail_url,
              match_key, published_at, fetched_at, duration_seconds, import_id, raw_json
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              raw_json = COALESCE(highlights.raw_json, excluded.raw_json),
              source_account = COALESCE(excluded.source_account, highlights.source_account),
              home_score = COALESCE(excluded.home_score, highlights.home_score),
              away_score = COALESCE(excluded.away_score, highlights.away_score),
              video_url = COALESCE(excluded.video_url, highlights.video_url),
              video_embed = COALESCE(excluded.video_embed, highlights.video_embed),
              thumbnail_url = COALESCE(excluded.thumbnail_url, highlights.thumbnail_url),
              match_key = COALESCE(excluded.match_key, highlights.match_key),
              duration_seconds = COALESCE(excluded.duration_seconds, highlights.duration_seconds),
              fetched_at = datetime('now')
          `)
          .bind(
            id, uuid, matchSlug, h.source, h.source_account ?? null, h.title,
            h.home_team, h.away_team,
            h.home_score ?? null, h.away_score ?? null,
            h.league ?? null, h.league_code ?? null,
            h.video_url, h.video_embed ?? null, h.thumbnail_url ?? null,
            h.match_key ?? null,
            h.published_at, h.duration_seconds ?? null, importId,
            h.regionRestriction ? JSON.stringify({ regionRestriction: h.regionRestriction }) : null
          )
      );
    }

    for (let i = 0; i < stmts.length; i += 100) {
      await this.db.batch(stmts.slice(i, i + 100));
    }

    return { inserted, updated };
  }

  /**
   * Get finished matches missing YouTube highlights (last 7 days)
   */
  async getMatchesMissingYouTubeHighlights(
    source: 'youtube' | 'youtube-shorts' = 'youtube',
    limit = 30,
  ): Promise<Array<{
    match_key: string;
    home_team: string;
    away_team: string;
    home_score: number;
    away_score: number;
    competition: string;
    competition_code: string;
    utc_date: string;
    status: string;
  }>> {
    const { results } = await this.db
      .prepare(`
        SELECT m.* FROM matches m
        WHERE m.status = 'FINISHED'
          AND m.utc_date >= datetime('now', '-7 days')
          AND NOT EXISTS (
            SELECT 1 FROM highlights h
            WHERE h.source = ? AND h.match_key = m.match_key AND m.match_key IS NOT NULL
          )
        ORDER BY m.utc_date DESC LIMIT ?
      `)
      .bind(source, limit)
      .all();

    return results as any[];
  }

  /**
   * Check if a match already has stats in match_stats table
   */
  async matchHasStats(matchKey: string): Promise<boolean> {
    const row = await this.db
      .prepare('SELECT COUNT(*) as cnt FROM match_stats WHERE match_key = ?')
      .bind(matchKey)
      .first<{ cnt: number }>();
    return (row?.cnt ?? 0) > 0;
  }

  /**
   * Get match info by match_key (for stats workflows)
   */
  async getMatch(matchKey: string): Promise<{
    home_team: string;
    away_team: string;
    utc_date: string;
    competition: string;
    competition_code: string;
    status: string;
    home_score: number | null;
    away_score: number | null;
  } | null> {
    return await this.db
      .prepare('SELECT home_team, away_team, utc_date, competition, competition_code, status, home_score, away_score FROM matches WHERE match_key = ?')
      .bind(matchKey)
      .first();
  }

  /**
   * Track ETL workflow run
   */
  async trackWorkflowRun(
    workflowId: string,
    workflowType: string,
    status: 'running' | 'completed' | 'failed',
    error?: string,
    metadata?: Record<string, unknown>
  ): Promise<void> {
    const isComplete = status === 'completed' || status === 'failed';

    await this.db
      .prepare(`
        INSERT INTO etl_runs (workflow_id, workflow_type, source, status, started_at, completed_at, error, metadata)
        VALUES (?, ?, ?, ?, datetime('now'), ?, ?, ?)
        ON CONFLICT(workflow_id) DO UPDATE SET
          status = excluded.status,
          completed_at = excluded.completed_at,
          error = excluded.error,
          metadata = excluded.metadata
      `)
      .bind(
        workflowId ?? `unknown-${Date.now()}`,
        workflowType ?? 'unknown',
        workflowType ?? 'unknown',
        status ?? 'running',
        isComplete ? new Date().toISOString() : null,
        error !== undefined ? error : null,
        metadata !== undefined ? JSON.stringify(metadata) : null
      )
      .run();
  }

  /**
   * Get match ID by match_key
   */
  async getMatchId(matchKey: string): Promise<string | null> {
    const result = await this.db
      .prepare('SELECT id FROM matches WHERE match_key = ? LIMIT 1')
      .bind(matchKey)
      .first<{ id: string }>();

    return result?.id ?? null;
  }

  /**
   * Update match with events and statistics using source priority.
   * Higher-priority sources overwrite lower-priority ones.
   * Priority: fotmob > sofascore > espn (lower index = higher priority).
   */
  async updateMatchStats(
    matchId: string,
    events: unknown[],
    statistics: unknown,
    importId?: number | null,
    source?: string
  ): Promise<void> {
    const existing = await this.db
      .prepare('SELECT events, statistics, events_source, statistics_source FROM matches WHERE id = ?')
      .bind(matchId)
      .first<{ events: string | null; statistics: string | null; events_source: string | null; statistics_source: string | null }>();

    let mergedEvents = events;
    let mergedStatistics = statistics;
    let eventsSource = source ?? null;
    let statisticsSource = source ?? null;

    if (existing?.events && existing.events_source && source) {
      const shouldOverwriteEvents = checkSourcePriority(existing.events_source, source);
      if (!shouldOverwriteEvents) {
        // Keep existing events
        try {
          mergedEvents = JSON.parse(existing.events) as unknown[];
          eventsSource = existing.events_source;
        } catch {
          // Existing malformed, overwrite
        }
      }
      logger.info('updateMatchStats:events_priority', {
        matchId,
        existingSource: existing.events_source,
        newSource: source,
        decision: shouldOverwriteEvents ? 'overwrite' : 'keep_existing',
      });
    }

    if (existing?.statistics && existing.statistics_source && source) {
      const shouldOverwriteStats = checkSourcePriority(existing.statistics_source, source);
      if (!shouldOverwriteStats) {
        // Keep existing statistics
        try {
          mergedStatistics = JSON.parse(existing.statistics) as Record<string, unknown>;
          statisticsSource = existing.statistics_source;
        } catch {
          // Existing malformed, overwrite
        }
      }
      logger.info('updateMatchStats:statistics_priority', {
        matchId,
        existingSource: existing.statistics_source,
        newSource: source,
        decision: shouldOverwriteStats ? 'overwrite' : 'keep_existing',
      });
    }

    await this.db
      .prepare(
        `UPDATE matches SET events = ?, statistics = ?, events_source = ?, statistics_source = ?, import_id = COALESCE(?, import_id), fetched_at = datetime('now') WHERE id = ?`
      )
      .bind(
        JSON.stringify(mergedEvents),
        JSON.stringify(mergedStatistics),
        eventsSource,
        statisticsSource,
        importId ?? null,
        matchId
      )
      .run();
  }

  /**
   * Get external match IDs for a match
   */
  async getExternalMatchIds(matchKey: string): Promise<{ fotmobMatchId: string | null; sofascoreMatchId: string | null; espnMatchId: string | null } | null> {
    const result = await this.db
      .prepare('SELECT fotmob_match_id, sofascore_match_id, espn_match_id FROM matches WHERE match_key = ? LIMIT 1')
      .bind(matchKey)
      .first<{ fotmob_match_id: string | null; sofascore_match_id: string | null; espn_match_id: string | null }>();

    if (!result) return null;

    return {
      fotmobMatchId: result.fotmob_match_id,
      sofascoreMatchId: result.sofascore_match_id,
      espnMatchId: result.espn_match_id,
    };
  }

  /**
   * Store external match ID for a provider
   */
  async storeExternalMatchId(
    matchKey: string,
    provider: 'fotmob' | 'sofascore' | 'espn',
    externalMatchId: string
  ): Promise<void> {
    const column = provider === 'fotmob' ? 'fotmob_match_id'
      : provider === 'sofascore' ? 'sofascore_match_id'
      : 'espn_match_id';

    await this.db
      .prepare(`UPDATE matches SET ${column} = ? WHERE match_key = ?`)
      .bind(externalMatchId, matchKey)
      .run();
  }

  /**
   * Get ETL pipeline status — last successful run per workflow type
   */
  async getEtlStatus(): Promise<Array<{
    workflow_type: string;
    status: string;
    last_completed: string | null;
    last_error: string | null;
    last_error_time: string | null;
    metadata: string | null;
  }>> {
    const { results } = await this.db
      .prepare(`
        SELECT
          workflow_type,
          status,
          completed_at as last_completed,
          error as last_error,
          CASE WHEN status = 'failed' THEN completed_at ELSE NULL END as last_error_time,
          metadata
        FROM etl_runs
        WHERE (workflow_type, completed_at) IN (
          SELECT workflow_type, MAX(completed_at)
          FROM etl_runs
          WHERE completed_at IS NOT NULL
          GROUP BY workflow_type
        )
        ORDER BY workflow_type
      `)
      .all();

    return results as any[];
  }
}
