import type { Highlight } from './types';

/**
 * Insert highlights with dedup — uses ON CONFLICT(source, video_url) DO NOTHING.
 * Returns count of actually inserted rows.
 */
export async function dedupInsertHighlights(
  db: D1Database,
  highlights: Highlight[],
  importId: number,
): Promise<number> {
  let inserted = 0;

  for (const h of highlights) {
    const id = `${h.source}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const matchSlug = generateHighlightSlug(h);

    const uuid = crypto.randomUUID();

    const result = await db.prepare(`
      INSERT INTO highlights (
        id, uuid, match_slug, source, source_account, title, home_team, away_team,
        home_score, away_score, league, league_code,
        video_url, video_embed, video_embed_fallback, thumbnail_url,
        match_key, published_at, fetched_at, duration_seconds, content_type, import_id, raw_json
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?, ?, ?)
      ON CONFLICT(source, video_url) WHERE video_url IS NOT NULL DO NOTHING
    `).bind(
      id, uuid, matchSlug, h.source, h.source_account ?? null,
      h.title, h.home_team, h.away_team,
      h.home_score ?? null, h.away_score ?? null,
      h.league ?? null, h.league_code ?? null,
      h.video_url ?? null, h.video_embed ?? null, h.video_embed_fallback ?? null, h.thumbnail_url ?? null,
      h.match_key ?? null, h.published_at,
      h.duration_seconds ?? null, h.content_type ?? 'highlight', importId,
      h.playback ? JSON.stringify({ playback: h.playback }) : null,
    ).run();

    if (result.meta.changes > 0) inserted++;
  }

  return inserted;
}

/**
 * Backfill league from the matches table for highlights that have a match_key
 * but no league set.
 */
export async function populateHighlightLeagues(db: D1Database): Promise<number> {
  const result = await db.prepare(`
    UPDATE highlights
    SET league = (
      SELECT m.competition FROM matches m
      WHERE m.match_key = highlights.match_key LIMIT 1
    )
    WHERE match_key IS NOT NULL
      AND match_key != ''
      AND (league IS NULL OR league = '' OR league = 'Unknown')
      AND EXISTS (
        SELECT 1 FROM matches m WHERE m.match_key = highlights.match_key
      )
  `).run();

  return result.meta.changes;
}

function generateHighlightSlug(h: Highlight): string {
  const home = h.home_team.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-');
  const away = h.away_team.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-');
  const date = (h.match_date ?? h.published_at)?.split('T')[0] || new Date().toISOString().split('T')[0];
  const uuid = crypto.randomUUID().replace(/-/g, '').substring(0, 12);
  return `${home}-vs-${away}-${date}-${uuid}`;
}
