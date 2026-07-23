import { describe, it, expect } from 'vitest';
import { buildContext } from '../src/context';

describe('buildContext', () => {
  const baseJob = {
    matchKey: 'PL:liverpool:arsenal:2026-03-15',
    homeTeam: 'Liverpool',
    awayTeam: 'Arsenal',
    homeScore: 2,
    awayScore: 1,
    league: 'Premier League',
    matchDate: '2026-03-15T15:00:00Z',
    highlights: [],
  };

  it('includes match header with score', () => {
    const ctx = buildContext(baseJob, null, [], []);
    expect(ctx).toContain('Liverpool 2-1 Arsenal');
    expect(ctx).toContain('Premier League');
  });

  it('includes highlights when present', () => {
    const job = {
      ...baseJob,
      highlights: [{ id: '1', title: 'Salah goal', source: 'reddit', url: 'https://example.com' }],
    };
    const ctx = buildContext(job, null, [], []);
    expect(ctx).toContain('Available Highlights (1)');
    expect(ctx).toContain('Salah goal (reddit)');
  });

  it('includes match events', () => {
    const events = JSON.stringify([
      { type: 'Goal', minute: 23, player: { name: 'Salah' }, team: { name: 'Liverpool' } },
    ]);
    const ctx = buildContext(baseJob, { events }, [], []);
    expect(ctx).toContain("23' [Goal] Salah (Liverpool)");
  });

  it('includes stats grouped by type', () => {
    const stats = [
      { stat_type: 'possession', team: 'home', value_decimal: 58.3, value_int: null, value_text: null },
      { stat_type: 'possession', team: 'away', value_decimal: 41.7, value_int: null, value_text: null },
    ];
    const ctx = buildContext(baseJob, null, stats, []);
    expect(ctx).toContain('Possession: Liverpool 58.3 - Arsenal 41.7');
  });

  it('includes news articles', () => {
    const news = [{ title: 'Liverpool dominate at Anfield', snippet: 'A stunning display...' }];
    const ctx = buildContext(baseJob, null, [], news);
    expect(ctx).toContain('Liverpool dominate at Anfield');
    expect(ctx).toContain('A stunning display...');
  });

  it('uses vs when no score', () => {
    const job = { ...baseJob, homeScore: undefined, awayScore: undefined };
    const ctx = buildContext(job, null, [], []);
    expect(ctx).toContain('Liverpool vs Arsenal');
  });
});
