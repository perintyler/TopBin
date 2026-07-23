import { describe, it, expect } from 'vitest';
import { EspnMatchExtractor } from './espn';

describe('EspnMatchExtractor', () => {
  it('fetches matches from ESPN scoreboard API', async () => {
    const extractor = new EspnMatchExtractor();
    const result = await extractor.extract('2026-03-22');

    expect(result.source).toBe('espn');
    expect(result.data.length).toBeGreaterThan(0);

    const match = result.data[0];
    expect(match).toHaveProperty('match_key');
    expect(match).toHaveProperty('home_team');
    expect(match).toHaveProperty('away_team');
    expect(match).toHaveProperty('competition_code');
    expect(match).toHaveProperty('status');
    expect(match).toHaveProperty('utc_date');
    expect(['SCHEDULED', 'LIVE', 'FINISHED', 'POSTPONED']).toContain(match.status);

    // match_key should follow canonical format: CODE:home:away:date
    expect(match.match_key).toMatch(/^[A-Z0-9]+:/);
  }, 30_000);

  it('includes matches from multiple leagues', async () => {
    const extractor = new EspnMatchExtractor();
    const result = await extractor.extract('2026-03-22');

    const leagues = new Set(result.data.map(m => m.competition_code));
    expect(leagues.size).toBeGreaterThan(1);
  }, 30_000);
});
