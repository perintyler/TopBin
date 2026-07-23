import { getDb } from './core.js';
import { rowToHighlight } from './highlights.js';
import type { Highlight, Story, StoryInput, HighlightRow, HighlightWithStoryRow } from './types.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function rowToStory(row: any, prefix: string = ''): Story {
  let keyMoments: unknown;
  let playerHighlights: unknown;
  let newsArticles: unknown[] = [];
  let matchEvents: unknown;
  let matchStatistics: unknown;

  try { if (row[`${prefix}key_moments`]) keyMoments = JSON.parse(row[`${prefix}key_moments`]); } catch { /* ignore */ }
  try { if (row[`${prefix}player_highlights`]) playerHighlights = JSON.parse(row[`${prefix}player_highlights`]); } catch { /* ignore */ }
  try { if (row[`${prefix}news_articles`]) newsArticles = JSON.parse(row[`${prefix}news_articles`]); } catch { /* ignore */ }
  try { if (row[`${prefix}match_events`]) matchEvents = JSON.parse(row[`${prefix}match_events`]); } catch { /* ignore */ }
  try { if (row[`${prefix}match_statistics`]) matchStatistics = JSON.parse(row[`${prefix}match_statistics`]); } catch { /* ignore */ }

  const context = {
    newsArticles,
    matchEvents,
    statistics: matchStatistics,
  };

  return {
    id: row[`${prefix}id`] || row.s_id,
    highlightId: row.highlight_id,
    matchKey: row.match_key,
    narrative: row[`${prefix}narrative`],
    keyMoments,
    playerHighlights,
    context,
    generatedAt: row[`${prefix}generated_at`],
    model: row[`${prefix}model`],
    tokensInput: row[`${prefix}tokens_input`],
    tokensOutput: row[`${prefix}tokens_output`],
  };
}

export function upsertStory(story: StoryInput): void {
  getDb().prepare(`
    INSERT INTO stories (
      id, highlight_id, match_key, narrative, key_moments, player_highlights,
      news_articles, match_events, match_statistics, generated_at, model,
      tokens_input, tokens_output
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(highlight_id) DO UPDATE SET
      narrative = excluded.narrative,
      key_moments = excluded.key_moments,
      player_highlights = excluded.player_highlights,
      news_articles = excluded.news_articles,
      match_events = excluded.match_events,
      match_statistics = excluded.match_statistics,
      generated_at = excluded.generated_at,
      model = excluded.model,
      tokens_input = excluded.tokens_input,
      tokens_output = excluded.tokens_output,
      updated_at = datetime('now')
  `).run(
    story.id,
    story.highlightId,
    story.matchKey ?? null,
    story.narrative,
    story.keyMoments ? JSON.stringify(story.keyMoments) : null,
    story.playerHighlights ? JSON.stringify(story.playerHighlights) : null,
    JSON.stringify(story.context.newsArticles),
    story.context.matchEvents ? JSON.stringify(story.context.matchEvents) : null,
    story.context.statistics ? JSON.stringify(story.context.statistics) : null,
    story.generatedAt,
    story.model,
    story.tokensInput,
    story.tokensOutput
  );
}

export function upsertStories(stories: StoryInput[]): void {
  for (const story of stories) {
    upsertStory(story);
  }
}

export function getStoryByHighlightId(highlightId: string): Story | null {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const row = getDb().prepare('SELECT * FROM stories WHERE highlight_id = ?').get(highlightId) as any;
  return row ? rowToStory(row) : null;
}

export function getStoriesByMatchKey(matchKey: string): Story[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = getDb().prepare('SELECT * FROM stories WHERE match_key = ?').all(matchKey) as any[];
  return rows.map(row => rowToStory(row));
}

export function getHighlightsWithoutStories(limit: number = 50): Highlight[] {
  const rows = getDb().prepare(`
    SELECT h.* FROM highlights h
    LEFT JOIN stories s ON h.id = s.highlight_id
    WHERE s.id IS NULL
      AND h.match_date >= datetime('now', '-30 days')
    ORDER BY h.published_at DESC
    LIMIT ?
  `).all(limit) as unknown as HighlightRow[];
  return rows.map(rowToHighlight);
}

export function getHighlightsWithStories(opts?: {
  league?: string;
  since?: string;
  limit?: number;
}): Array<Highlight & { story?: Story }> {
  let sql = `
    SELECT h.*,
           s.id as s_id, s.narrative as s_narrative, s.key_moments as s_key_moments,
           s.player_highlights as s_player_highlights, s.news_articles as s_news_articles,
           s.match_events as s_match_events, s.match_statistics as s_match_statistics,
           s.generated_at as s_generated_at, s.model as s_model,
           s.tokens_input as s_tokens_input, s.tokens_output as s_tokens_output
    FROM highlights h
    LEFT JOIN stories s ON h.id = s.highlight_id
  `;
  const conditions: string[] = [];
  const params: unknown[] = [];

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
  sql += ' ORDER BY h.published_at DESC';
  if (opts?.limit) {
    sql += ' LIMIT ?';
    params.push(opts.limit);
  }

  const rows = getDb().prepare(sql).all(...params as any[]) as unknown as HighlightWithStoryRow[];
  return rows.map(row => {
    const highlight = rowToHighlight(row);
    let story: Story | undefined;
    if (row.s_id) {
      story = rowToStory(row, 's_');
    }
    return { ...highlight, story };
  });
}

export function getStoryStats(): {
  totalStories: number;
  storiesByModel: Record<string, number>;
  totalTokensInput: number;
  totalTokensOutput: number;
  avgTokensInput: number;
  avgTokensOutput: number;
} {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const totalStories = (getDb().prepare('SELECT COUNT(*) as count FROM stories').get() as any).count;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const modelCounts = getDb().prepare('SELECT model, COUNT(*) as count FROM stories GROUP BY model').all() as any[];
  const storiesByModel: Record<string, number> = {};
  for (const row of modelCounts) {
    storiesByModel[row.model] = row.count;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tokenStats = getDb().prepare(`
    SELECT
      SUM(tokens_input) as total_input,
      SUM(tokens_output) as total_output,
      AVG(tokens_input) as avg_input,
      AVG(tokens_output) as avg_output
    FROM stories
  `).get() as any;

  return {
    totalStories,
    storiesByModel,
    totalTokensInput: tokenStats.total_input || 0,
    totalTokensOutput: tokenStats.total_output || 0,
    avgTokensInput: tokenStats.avg_input || 0,
    avgTokensOutput: tokenStats.avg_output || 0,
  };
}

export function deleteStoryByHighlightId(highlightId: string): void {
  getDb().prepare('DELETE FROM stories WHERE highlight_id = ?').run(highlightId);
}

export function deleteOldStories(daysOld: number = 90): { deleted: number } {
  const result = getDb().prepare(`
    DELETE FROM stories
    WHERE created_at < datetime('now', '-' || ? || ' days')
  `).run(daysOld);
  return { deleted: Number(result.changes ?? 0) };
}
