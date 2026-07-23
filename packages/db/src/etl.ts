import { getDb, withTransaction } from './core.js';
import { queueETLRunUpsertById, queueImportUpsertById } from './outbox.js';
import type { ETLRunInput, Import } from './types.js';

export function logETLRun(run: ETLRunInput, importId?: number | null): void {
  withTransaction(() => {
    const result = getDb().prepare(`
      INSERT INTO etl_runs (source, completed_at, records_fetched, records_inserted, records_updated, error, import_id)
      VALUES (?, datetime('now'), ?, ?, ?, ?, ?)
    `).run(run.source, run.recordsFetched, run.recordsInserted, run.recordsUpdated, run.error ?? null, importId ?? null);
    queueETLRunUpsertById(Number(result.lastInsertRowid));
  });
}

export function createImport(trigger: string): number {
  return withTransaction(() => {
    const result = getDb().prepare(`INSERT INTO imports (trigger) VALUES (?)`).run(trigger);
    const id = Number(result.lastInsertRowid);
    queueImportUpsertById(id);
    return id;
  });
}

export function completeImport(id: number, summary: unknown): void {
  withTransaction(() => {
    getDb().prepare(`UPDATE imports SET completed_at = datetime('now'), summary = ? WHERE id = ?`).run(JSON.stringify(summary), id);
    queueImportUpsertById(id);
  });
}

export function getRecentImports(limit: number = 20): Import[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = getDb().prepare(`SELECT * FROM imports ORDER BY id DESC LIMIT ?`).all(limit) as any[];
  return rows.map(r => {
    let summary: unknown = null;
    try { if (r.summary) summary = JSON.parse(r.summary); } catch { /* ignore */ }
    return {
      id: r.id,
      startedAt: r.started_at,
      completedAt: r.completed_at,
      trigger: r.trigger,
      summary,
    };
  });
}

export function getETLStats(): {
  totalHighlights: number;
  totalMatches: number;
  highlightsBySource: Record<string, number>;
  lastRuns: Array<{
    source: string;
    startedAt: string;
    completedAt: string | null;
    recordsFetched: number;
    recordsInserted: number;
    recordsUpdated: number;
    error: string | null;
  }>;
} {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const totalHighlights = (getDb().prepare('SELECT COUNT(*) as count FROM highlights').get() as any).count;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const totalMatches = (getDb().prepare('SELECT COUNT(*) as count FROM matches').get() as any).count;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sourceCounts = getDb().prepare('SELECT source, COUNT(*) as count FROM highlights GROUP BY source').all() as any[];

  const highlightsBySource: Record<string, number> = {};
  for (const row of sourceCounts) {
    highlightsBySource[row.source] = row.count;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const lastRuns = getDb().prepare(`
    SELECT source, started_at, completed_at, records_fetched, records_inserted, records_updated, error
    FROM etl_runs
    ORDER BY id DESC
    LIMIT 20
  `).all() as any[];

  return {
    totalHighlights,
    totalMatches,
    highlightsBySource,
    lastRuns: lastRuns.map((r) => ({
      source: r.source,
      startedAt: r.started_at,
      completedAt: r.completed_at,
      recordsFetched: r.records_fetched,
      recordsInserted: r.records_inserted,
      recordsUpdated: r.records_updated,
      error: r.error,
    })),
  };
}

export function getReplicatedTableCounts(): Record<string, number> {
  const tables = ['highlights', 'matches', 'imports', 'etl_runs'];
  const counts: Record<string, number> = {};
  for (const table of tables) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const row = getDb().prepare(`SELECT COUNT(*) as count FROM ${table}`).get() as any;
    counts[table] = row.count;
  }
  return counts;
}
