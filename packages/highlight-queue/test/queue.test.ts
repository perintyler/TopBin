import { describe, it, expect, vi, beforeEach } from 'vitest';
import { HighlightQueue } from '../src/queue';

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Build a fake highlight row as it comes back from the JOIN query. */
function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    uuid: 'abc-123',
    source: 'twitter',
    title: 'Arsenal vs Liverpool',
    home_team: 'Arsenal',
    away_team: 'Liverpool',
    home_score: 2,
    away_score: 1,
    video_url: 'https://example.com/vid.mp4',
    video_embed: null,
    video_dead: 0,
    thumbnail_url: 'https://example.com/thumb.jpg',
    published_at: '2026-03-15T15:00:00Z',
    match_slug: 'arsenal-liverpool-abc123',
    match_key: 'PL:arsenal:liverpool:2026-03-15',
    match_date: '2026-03-15T15:00:00Z',
    events: '[{"type":"goal","player":"Saka","minute":23}]',
    competition: 'Premier League',
    competition_code: 'PL',
    matchday: '28',
    match_status: 'FINISHED',
    story_narrative: 'Arsenal dominated from the start.',
    story_key_moments: '[]',
    story_player_highlights: '[]',
    watched: 0,
    liked: 0,
    disliked: 0,
    ...overrides,
  };
}

/** Create a mock D1 that returns controlled results for sequential .all() calls. */
function createMockDB(...allResults: Record<string, unknown>[][]) {
  let callIndex = 0;
  return {
    prepare: vi.fn().mockReturnValue({
      bind: vi.fn().mockReturnThis(),
      all: vi.fn().mockImplementation(async () => {
        const results = allResults[callIndex] ?? [];
        callIndex++;
        return { results };
      }),
    }),
  } as unknown as D1Database;
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────────

describe('HighlightQueue', () => {
  describe('pop', () => {
    it('returns weighted results when unwatched highlights exist', async () => {
      const rows = [makeRow({ id: 1 }), makeRow({ id: 2, match_key: 'PL:chelsea:spurs:2026-03-14' })];
      // First .all() → weighted query rows, second .all() → match_stats (empty)
      const db = createMockDB(rows, []);
      const queue = new HighlightQueue(db, 1);

      const result = await queue.pop();

      expect(result).not.toBeNull();
      expect(result!.bucket).toBe('weighted');
      expect(result!.highlights).toHaveLength(2);
      expect(result!.reset).toBeUndefined();
    });

    it('falls back to unenriched when weighted returns empty', async () => {
      const rows = [makeRow({ id: 5 })];
      // weighted primary (empty) → weighted fallback (empty) → unenriched (rows) → match_stats (empty)
      const db = createMockDB([], [], rows, []);
      const queue = new HighlightQueue(db, 1);

      const result = await queue.pop();

      expect(result).not.toBeNull();
      expect(result!.bucket).toBe('unenriched');
    });

    it('falls back to least-watched when weighted and unenriched both empty', async () => {
      const rows = [makeRow({ id: 5 })];
      // weighted primary (empty) → weighted fallback (empty) → unenriched (empty) → least-watched (rows) → match_stats (empty)
      const db = createMockDB([], [], [], rows, []);
      const queue = new HighlightQueue(db, 1);

      const result = await queue.pop();

      expect(result).not.toBeNull();
      expect(result!.bucket).toBe('least-watched');
      expect(result!.reset).toBe(true);
    });

    it('returns null when no highlights exist at all', async () => {
      // weighted primary (empty) → weighted fallback (empty) → unenriched (empty) → least-watched (empty)
      const db = createMockDB([], [], [], []);
      const queue = new HighlightQueue(db, 1);

      const result = await queue.pop();

      expect(result).toBeNull();
    });
  });

  describe('popOne', () => {
    it('returns the first highlight from the batch', async () => {
      const rows = [makeRow({ id: 10 }), makeRow({ id: 11 })];
      const db = createMockDB(rows, []);
      const queue = new HighlightQueue(db, 1);

      const result = await queue.popOne();

      expect(result.highlight).not.toBeNull();
      expect(result.highlight!.id).toBe(10);
      expect(result.bucket).toBe('weighted');
    });

    it('returns null highlight when queue is empty', async () => {
      const db = createMockDB([], [], [], []);
      const queue = new HighlightQueue(db, 1);

      const result = await queue.popOne();

      expect(result.highlight).toBeNull();
    });
  });

  describe('hydration', () => {
    it('converts snake_case to camelCase', async () => {
      const db = createMockDB([makeRow()], []);
      const queue = new HighlightQueue(db, 1);

      const result = await queue.pop();
      const h = result!.highlights[0];

      expect(h.homeTeam).toBe('Arsenal');
      expect(h.awayTeam).toBe('Liverpool');
      expect(h.videoUrl).toBe('https://example.com/vid.mp4');
      expect(h.matchSlug).toBe('arsenal-liverpool-abc123');
    });

    it('nests story fields under h.story', async () => {
      const db = createMockDB([makeRow()], []);
      const queue = new HighlightQueue(db, 1);

      const result = await queue.pop();
      const h = result!.highlights[0];

      expect(h.story).toBeDefined();
      const story = h.story as any;
      expect(story.narrative).toBe('Arsenal dominated from the start.');
      expect(story.keyMoments).toEqual([]);
      expect(story.playerHighlights).toEqual([]);

      // Flat story fields should be removed
      expect(h.storyNarrative).toBeUndefined();
      expect(h.storyKeyMoments).toBeUndefined();
      expect(h.storyPlayerHighlights).toBeUndefined();
    });

    it('nests match fields under h.match via attachMatch', async () => {
      const db = createMockDB([makeRow()], []);
      const queue = new HighlightQueue(db, 1);

      const result = await queue.pop();
      const h = result!.highlights[0];

      expect(h.match).toBeDefined();
      const match = h.match as any;
      expect(match.competition).toBe('Premier League');
      expect(match.competitionCode).toBe('PL');
      expect(match.events).toEqual([{ type: 'goal', player: 'Saka', minute: 23 }]);

      // Flat match fields should be removed
      expect(h.events).toBeUndefined();
      expect(h.competition).toBeUndefined();
    });

    it('attaches match statistics when stats rows exist', async () => {
      const statsRows = [
        { match_key: 'PL:arsenal:liverpool:2026-03-15', stat_type: 'possession', team: 'home', value_decimal: 0.58, value_int: null, value_text: null },
        { match_key: 'PL:arsenal:liverpool:2026-03-15', stat_type: 'possession', team: 'away', value_decimal: 0.42, value_int: null, value_text: null },
        { match_key: 'PL:arsenal:liverpool:2026-03-15', stat_type: 'shots_total', team: 'home', value_decimal: null, value_int: 16, value_text: null },
        { match_key: 'PL:arsenal:liverpool:2026-03-15', stat_type: 'shots_total', team: 'away', value_decimal: null, value_int: 9, value_text: null },
      ];
      // First .all() → highlight rows, second .all() → stats rows
      const db = createMockDB([makeRow()], statsRows);
      const queue = new HighlightQueue(db, 1);

      const result = await queue.pop();
      const match = (result!.highlights[0].match as any);

      expect(match.statistics).toBeDefined();
      expect(match.statistics.possession).toEqual({ home: '58%', away: '42%' });
      expect(match.statistics.shotsTotal).toEqual({ home: 16, away: 9 });
    });
  });

  describe('SQL construction', () => {
    it('passes userId for interaction filtering', async () => {
      const db = createMockDB([], [], [], []);
      const queue = new HighlightQueue(db, 42);

      await queue.pop();

      // The weighted query should bind userId multiple times
      const bindCall = (db.prepare as any).mock.results[0].value.bind;
      const boundArgs = bindCall.mock.calls[0];
      // userId appears as: LEFT JOIN param, exclude-watched param, exclude-disliked param
      expect(boundArgs.filter((a: unknown) => a === 42).length).toBeGreaterThanOrEqual(3);
    });

    it('uses ORDER BY with RANDOM, source boost, and linear decay in weighted query', async () => {
      const db = createMockDB([], [], [], []);
      const queue = new HighlightQueue(db, 1);

      await queue.pop();

      const sql = (db.prepare as any).mock.calls[0][0] as string;
      expect(sql).toContain('ABS(RANDOM())');
      expect(sql).toContain('julianday');
      expect(sql).toContain('CASE h.source');
      expect(sql).toContain("WHEN 'reddit'");
      expect(sql).toContain("WHEN 'twitter'");
    });

    it('excludes watched AND disliked in weighted query', async () => {
      const db = createMockDB([], [], [], []);
      const queue = new HighlightQueue(db, 1);

      await queue.pop();

      const sql = (db.prepare as any).mock.calls[0][0] as string;
      expect(sql).toContain('watched = 1');
      expect(sql).toContain('disliked = 1');
    });

    it('only excludes disliked in least-watched fallback', async () => {
      // weighted primary (empty) → weighted fallback (empty) → unenriched (empty) → least-watched (empty)
      const db = createMockDB([], [], [], []);
      const queue = new HighlightQueue(db, 1);

      await queue.pop();

      // Fourth prepare call is the least-watched query (after weighted×2 + unenriched)
      const sql = (db.prepare as any).mock.calls[3][0] as string;
      expect(sql).toContain('disliked = 1');
      expect(sql).toContain('watched_count');
      expect(sql).toContain('RANDOM()');
    });
  });
});
