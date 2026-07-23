import { getDb, withTransaction, REPLICATED_HIGHLIGHT_COLUMNS, REPLICATED_MATCH_COLUMNS, REPLICATED_IMPORT_COLUMNS, REPLICATED_ETL_RUN_COLUMNS } from './core.js';
import type { D1OutboxItem, D1OutboxRow } from './types.js';

function normalizeOutboxError(err: unknown): string {
  if (err instanceof Error) return err.message.slice(0, 500);
  return String(err).slice(0, 500);
}

export function rowToD1OutboxItem(row: D1OutboxRow): D1OutboxItem {
  return {
    id: row.id,
    tableName: row.table_name,
    op: row.op,
    opVersion: row.op_version,
    payload: JSON.parse(row.payload_json),
    priority: row.priority,
    attempts: row.attempts,
    status: row.status,
    leaseExpiresAt: row.lease_expires_at,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    flushedAt: row.flushed_at,
  };
}

export function enqueueD1Outbox(tableName: string, op: string, payload: unknown, priority: number = 100): void {
  getDb().prepare(`
    INSERT INTO d1_outbox (table_name, op, op_version, payload_json, priority)
    VALUES (?, ?, 1, ?, ?)
  `).run(tableName, op, JSON.stringify(payload), priority);
}

export function queueHighlightUpsertById(id: string): void {
  const row = getDb().prepare(`SELECT ${REPLICATED_HIGHLIGHT_COLUMNS} FROM highlights WHERE id = ?`).get(id);
  if (row) enqueueD1Outbox('highlights', 'highlight_upsert', row, 200);
}

export function queueMatchUpsertById(id: string): void {
  const row = getDb().prepare(`SELECT ${REPLICATED_MATCH_COLUMNS} FROM matches WHERE id = ?`).get(id);
  if (row) enqueueD1Outbox('matches', 'match_upsert', row, 150);
}

export function queueImportUpsertById(id: number): void {
  const row = getDb().prepare(`SELECT ${REPLICATED_IMPORT_COLUMNS} FROM imports WHERE id = ?`).get(id);
  if (row) enqueueD1Outbox('imports', 'import_upsert', row, 50);
}

export function queueETLRunUpsertById(id: number): void {
  const row = getDb().prepare(`SELECT ${REPLICATED_ETL_RUN_COLUMNS} FROM etl_runs WHERE id = ?`).get(id);
  if (row) enqueueD1Outbox('etl_runs', 'etl_run_upsert', row, 250);
}

export function claimD1OutboxBatch(limit: number = 50, leaseSeconds: number = 60): D1OutboxItem[] {
  return withTransaction(() => {
    const rows = getDb().prepare(`
      SELECT * FROM d1_outbox
      WHERE status = 'pending'
         OR (status = 'processing' AND lease_expires_at IS NOT NULL AND lease_expires_at < datetime('now'))
      ORDER BY priority ASC, id ASC
      LIMIT ?
    `).all(limit) as unknown as D1OutboxRow[];
    if (rows.length === 0) return [];

    const lease = `+${leaseSeconds} seconds`;
    const update = getDb().prepare(`
      UPDATE d1_outbox
      SET status = 'processing',
          lease_expires_at = datetime('now', ?),
          updated_at = datetime('now')
      WHERE id = ?
    `);
    for (const row of rows) update.run(lease, row.id);

    const claimed = getDb().prepare(
      `SELECT * FROM d1_outbox WHERE id IN (${rows.map(() => '?').join(',')}) ORDER BY priority ASC, id ASC`
    ).all(...rows.map((row) => row.id)) as unknown as D1OutboxRow[];
    return claimed.map(rowToD1OutboxItem);
  });
}

export function markD1OutboxDone(ids: number[]): void {
  if (ids.length === 0) return;
  withTransaction(() => {
    const stmt = getDb().prepare(`
      UPDATE d1_outbox
      SET status = 'done',
          lease_expires_at = NULL,
          flushed_at = datetime('now'),
          last_error = NULL,
          updated_at = datetime('now')
      WHERE id = ?
    `);
    for (const id of ids) stmt.run(id);
  });
}

export function markD1OutboxFailure(id: number, err: unknown, dead: boolean = false): void {
  getDb().prepare(`
    UPDATE d1_outbox
    SET status = ?,
        attempts = attempts + 1,
        lease_expires_at = NULL,
        last_error = ?,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(dead ? 'dead' : 'pending', normalizeOutboxError(err), id);
}

export function pruneDoneD1Outbox(days: number = 7): number {
  const result = getDb().prepare(`
    DELETE FROM d1_outbox
    WHERE status = 'done'
      AND created_at < datetime('now', '-' || ? || ' days')
  `).run(days);
  return Number(result.changes ?? 0);
}

export function getRecentD1OutboxErrors(limit: number = 10): Array<{
  id: number;
  tableName: string;
  op: string;
  attempts: number;
  lastError: string;
  updatedAt: string;
}> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = getDb().prepare(`
    SELECT id, table_name, op, attempts, last_error, updated_at
    FROM d1_outbox
    WHERE last_error IS NOT NULL
    ORDER BY updated_at DESC
    LIMIT ?
  `).all(limit) as any[];
  return rows.map((row) => ({
    id: row.id,
    tableName: row.table_name,
    op: row.op,
    attempts: row.attempts,
    lastError: row.last_error,
    updatedAt: row.updated_at,
  }));
}

export function getD1OutboxStatus(): {
  pending: number;
  processing: number;
  dead: number;
  oldestPendingAgeSec: number | null;
  lastSuccessAt: string | null;
  recentLatencyP50Ms: number | null;
  recentLatencyP95Ms: number | null;
} {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const counts = getDb().prepare(`
    SELECT
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status = 'processing' THEN 1 ELSE 0 END) AS processing,
      SUM(CASE WHEN status = 'dead' THEN 1 ELSE 0 END) AS dead
    FROM d1_outbox
  `).get() as any;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const oldestPending = getDb().prepare(`
    SELECT CAST((julianday('now') - julianday(MIN(created_at))) * 86400 AS INTEGER) AS age_sec
    FROM d1_outbox
    WHERE status = 'pending'
  `).get() as any;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const lastSuccess = getDb().prepare(`
    SELECT MAX(flushed_at) AS flushed_at
    FROM d1_outbox
    WHERE status = 'done'
  `).get() as any;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const latencyRows = getDb().prepare(`
    SELECT created_at, flushed_at
    FROM d1_outbox
    WHERE status = 'done'
      AND flushed_at IS NOT NULL
      AND flushed_at >= datetime('now', '-7 days')
    ORDER BY flushed_at DESC
    LIMIT 5000
  `).all() as any[];

  const latencies = latencyRows
    .map((row) => Date.parse(`${row.flushed_at}Z`) - Date.parse(`${row.created_at}Z`))
    .filter((ms) => Number.isFinite(ms) && ms >= 0)
    .sort((a, b) => a - b);

  const pickPercentile = (values: number[], percentile: number): number | null => {
    if (values.length === 0) return null;
    const index = Math.min(values.length - 1, Math.max(0, Math.ceil(values.length * percentile) - 1));
    return values[index];
  };

  return {
    pending: counts.pending ?? 0,
    processing: counts.processing ?? 0,
    dead: counts.dead ?? 0,
    oldestPendingAgeSec: oldestPending.age_sec ?? null,
    lastSuccessAt: lastSuccess.flushed_at ?? null,
    recentLatencyP50Ms: pickPercentile(latencies, 0.5),
    recentLatencyP95Ms: pickPercentile(latencies, 0.95),
  };
}
