import { describe, it, expect } from 'vitest';
import { toCamel, attachMatch, buildStatsObject } from '../src/helpers';

describe('toCamel', () => {
  it('converts snake_case keys to camelCase', () => {
    const result = toCamel({
      home_team: 'Arsenal',
      away_team: 'Liverpool',
      video_url: 'https://example.com/vid.mp4',
      match_key: 'PL:arsenal:liverpool:2026-03-01',
      published_at: '2026-03-01T15:00:00Z',
    });
    expect(result.homeTeam).toBe('Arsenal');
    expect(result.awayTeam).toBe('Liverpool');
    expect(result.videoUrl).toBe('https://example.com/vid.mp4');
    expect(result.matchKey).toBe('PL:arsenal:liverpool:2026-03-01');
    expect(result.publishedAt).toBe('2026-03-01T15:00:00Z');
  });

  it('handles keys with multiple underscores', () => {
    const result = toCamel({ story_key_moments: '[]' });
    expect(result.storyKeyMoments).toBe('[]');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// attachMatch — reshapes flat JOIN row into nested { match: { events, ... } }
// The frontend expects h.match.events, h.match.statistics, etc.
// ─────────────────────────────────────────────────────────────────────────────

describe('attachMatch', () => {
  it('nests match fields under h.match and removes originals', () => {
    const h: Record<string, unknown> = {
      id: 1,
      homeTeam: 'Arsenal',
      awayTeam: 'Liverpool',
      events: '[{"type":"goal","minute":23}]',
      competition: 'Premier League',
      competitionCode: 'PL',
      matchday: '28',
      matchStatus: 'FINISHED',
      homeScore: 2,
      awayScore: 1,
    };
    attachMatch(h);

    // Match object should exist with parsed events
    const match = h.match as any;
    expect(match).toBeDefined();
    expect(match.events).toEqual([{ type: 'goal', minute: 23 }]);
    expect(match.competition).toBe('Premier League');
    expect(match.competitionCode).toBe('PL');
    expect(match.homeTeam).toBe('Arsenal');
    expect(match.awayTeam).toBe('Liverpool');
    expect(match.homeScore).toBe(2);
    expect(match.awayScore).toBe(1);

    // Original flat keys should be removed
    expect(h.events).toBeUndefined();
    expect(h.competition).toBeUndefined();
    expect(h.competitionCode).toBeUndefined();
    expect(h.matchday).toBeUndefined();
    expect(h.matchStatus).toBeUndefined();
  });

  it('attaches statistics when provided', () => {
    const h: Record<string, unknown> = {
      events: '[]',
      competition: 'PL',
    };
    const stats = { possession: { home: 0.62, away: 0.38 } };
    attachMatch(h, stats);

    expect((h.match as any).statistics).toEqual(stats);
  });

  it('handles invalid JSON in events', () => {
    const h: Record<string, unknown> = { events: 'not json', competition: 'PL' };
    attachMatch(h);
    expect((h.match as any).events).toBeNull();
  });

});

// ─────────────────────────────────────────────────────────────────────────────
// buildStatsObject — converts match_stats DB rows into the shape the
// StatsOverlay component expects: { possession: { home, away }, ... }
// ─────────────────────────────────────────────────────────────────────────────

describe('buildStatsObject', () => {
  it('groups stats by frontend key with home/away values', () => {
    const rows = [
      { stat_type: 'possession', team: 'home', value_decimal: 0.62, value_int: null, value_text: null },
      { stat_type: 'possession', team: 'away', value_decimal: 0.38, value_int: null, value_text: null },
      { stat_type: 'shots_total', team: 'home', value_decimal: null, value_int: 15, value_text: null },
      { stat_type: 'shots_total', team: 'away', value_decimal: null, value_int: 8, value_text: null },
      { stat_type: 'xg', team: 'home', value_decimal: 2.14, value_int: null, value_text: null },
      { stat_type: 'xg', team: 'away', value_decimal: 0.87, value_int: null, value_text: null },
    ];
    const result = buildStatsObject(rows);

    expect(result.possession).toEqual({ home: '62%', away: '38%' });
    expect(result.shotsTotal).toEqual({ home: 15, away: 8 });
    expect(result.xG).toEqual({ home: 2.14, away: 0.87 });
  });

  it('prefers value_decimal over value_int over value_text', () => {
    const rows = [
      { stat_type: 'possession', team: 'home', value_decimal: 0.55, value_int: 55, value_text: '55%' },
    ];
    const result = buildStatsObject(rows);
    expect(result.possession.home).toBe('55%');
  });

  it('falls back to value_int when value_decimal is null', () => {
    const rows = [
      { stat_type: 'shots_total', team: 'home', value_decimal: null, value_int: 12, value_text: null },
    ];
    const result = buildStatsObject(rows);
    expect(result.shotsTotal.home).toBe(12);
  });

});

// ─────────────────────────────────────────────────────────────────────────────
// End-to-end data shape: simulate what the API returns to the frontend
// This is the most important test — it validates the contract between
// worker.ts and App.svelte/Feed.svelte
// ─────────────────────────────────────────────────────────────────────────────

describe('API response shape (toCamel + attachMatch + buildStatsObject)', () => {
  it('produces the shape the Svelte frontend expects', () => {
    // Simulate a raw DB row from the JOIN query
    const dbRow = {
      id: 42,
      source: 'scorebat',
      title: 'Arsenal vs Liverpool',
      home_team: 'Arsenal',
      away_team: 'Liverpool',
      home_score: 2,
      away_score: 1,
      league: 'Premier League',
      league_code: 'PL',
      video_url: 'https://example.com/vid.mp4',
      video_embed: '<iframe src="..."></iframe>',
      thumbnail_url: 'https://example.com/thumb.jpg',
      published_at: '2026-03-01T15:00:00Z',
      match_slug: 'arsenal-liverpool-abc123',
      match_key: 'PL:arsenal:liverpool:2026-03-01',
      events: '[{"type":"goal","player":"Saka","minute":23}]',
      competition: 'Premier League',
      competition_code: 'PL',
      matchday: '28',
      match_status: 'FINISHED',
      watched: 0,
      liked: 0,
      disliked: 0,
    };

    // Simulate match_stats rows
    const statsRows = [
      { stat_type: 'possession', team: 'home', value_decimal: 0.58, value_int: null, value_text: null },
      { stat_type: 'possession', team: 'away', value_decimal: 0.42, value_int: null, value_text: null },
      { stat_type: 'shots_total', team: 'home', value_decimal: null, value_int: 16, value_text: null },
      { stat_type: 'shots_total', team: 'away', value_decimal: null, value_int: 9, value_text: null },
    ];

    // Step 1: Convert to camelCase (like worker.ts does)
    const h = toCamel(dbRow);

    // Step 2: Build stats object
    const statistics = buildStatsObject(statsRows);

    // Step 3: Attach match (like worker.ts does)
    attachMatch(h, statistics);

    // Verify the shape the frontend reads
    expect(h.homeTeam).toBe('Arsenal');
    expect(h.awayTeam).toBe('Liverpool');
    expect(h.matchSlug).toBe('arsenal-liverpool-abc123');
    expect(h.videoUrl).toBe('https://example.com/vid.mp4');

    // Match nested object
    const match = h.match as any;
    expect(match.events).toEqual([{ type: 'goal', player: 'Saka', minute: 23 }]);
    expect(match.statistics.possession).toEqual({ home: '58%', away: '42%' });
    expect(match.statistics.shotsTotal).toEqual({ home: 16, away: 9 });
    expect(match.competition).toBe('Premier League');

    // Flat match fields should be cleaned up
    expect(h.events).toBeUndefined();
    expect(h.competition).toBeUndefined();
  });
});
