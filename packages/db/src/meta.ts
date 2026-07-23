import { getDb } from './core.js';

export function getMeta(key: string): string | null {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const row = getDb().prepare('SELECT value FROM meta WHERE key = ?').get(key) as any;
  return row?.value ?? null;
}

export function setMeta(key: string, value: string): void {
  getDb().prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

export function insertFeedback(highlightId: string, metadata: unknown): void {
  getDb().prepare('INSERT INTO feedback (highlight_id, metadata) VALUES (?, ?)').run(highlightId, JSON.stringify(metadata));
}
