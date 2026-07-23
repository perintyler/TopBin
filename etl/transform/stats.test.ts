import { describe, it, expect } from 'vitest';
import {
  normalizeFBrefStats,
  normalizeSofascoreStats,
  normalizeEspnStats,
  normalizeFotmobStats,
} from './stats';

const MATCH_KEY = 'PL:arsenal:liverpool:2026-03-01';

/** Helper: find a specific stat from normalized output */
function findStat(stats: any[], statType: string, team: 'home' | 'away') {
  return stats.find(s => s.stat_type === statType && s.team === team);
}

describe('normalizeFBrefStats', () => {
  const rawStats = {
    Possession: { home: '62%', away: '38%' },
    Sh: { home: '18', away: '8' },
    SoT: { home: '7', away: '3' },
    xG: { home: '2.14', away: '0.87' },
    Cmp: { home: '450', away: '280' },
    Att: { home: '520', away: '350' },
    Fls: { home: '11', away: '14' },
    CrdY: { home: '2', away: '3' },
    CrdR: { home: '0', away: '1' },
  };

  it('normalizes possession as decimal between 0 and 1', () => {
    const stats = normalizeFBrefStats(MATCH_KEY, rawStats);
    expect(findStat(stats, 'possession', 'home')?.value_decimal).toBeCloseTo(0.62);
    expect(findStat(stats, 'possession', 'away')?.value_decimal).toBeCloseTo(0.38);
  });

  it('normalizes shots as integers', () => {
    const stats = normalizeFBrefStats(MATCH_KEY, rawStats);
    expect(findStat(stats, 'shots_total', 'home')?.value_int).toBe(18);
    expect(findStat(stats, 'shots_on_target', 'away')?.value_int).toBe(3);
  });

  it('normalizes xG as decimal', () => {
    const stats = normalizeFBrefStats(MATCH_KEY, rawStats);
    expect(findStat(stats, 'xg', 'home')?.value_decimal).toBeCloseTo(2.14);
  });

  it('calculates pass accuracy from Cmp/Att', () => {
    const stats = normalizeFBrefStats(MATCH_KEY, rawStats);
    expect(findStat(stats, 'pass_accuracy', 'home')?.value_decimal).toBeCloseTo(450 / 520);
    expect(findStat(stats, 'passes_completed', 'home')?.value_int).toBe(450);
    expect(findStat(stats, 'passes_total', 'home')?.value_int).toBe(520);
  });

  it('skips missing fields gracefully', () => {
    const stats = normalizeFBrefStats(MATCH_KEY, { Sh: { home: '10', away: '5' } });
    expect(stats).toHaveLength(2);
    expect(findStat(stats, 'possession', 'home')).toBeUndefined();
  });
});

describe('normalizeSofascoreStats', () => {
  const rawStats = {
    possession: { home: '61', away: '39' },
    totalShots: { home: '15', away: '7' },
    shotsOnTarget: { home: '6', away: '2' },
    expectedGoals: { home: '1.85', away: '0.62' },
    cornerKicks: { home: '8', away: '3' },
    fouls: { home: '12', away: '15' },
    offsides: { home: '2', away: '4' },
    passes: { home: '550', away: '320' },
    accuratePasses: { home: '470', away: '250' },
    saves: { home: '3', away: '5' },
  };

  it('normalizes Sofascore integer possession to decimal', () => {
    // Sofascore sends "61" not "61%" — this is a key difference from FBref
    const stats = normalizeSofascoreStats(MATCH_KEY, rawStats);
    expect(findStat(stats, 'possession', 'home')?.value_decimal).toBeCloseTo(0.61);
    expect(findStat(stats, 'possession', 'away')?.value_decimal).toBeCloseTo(0.39);
  });

  it('normalizes shot counts', () => {
    const stats = normalizeSofascoreStats(MATCH_KEY, rawStats);
    expect(findStat(stats, 'shots_total', 'home')?.value_int).toBe(15);
    expect(findStat(stats, 'shots_on_target', 'away')?.value_int).toBe(2);
  });

  it('derives pass accuracy from accuratePasses/passes when passAccuracy absent', () => {
    const stats = normalizeSofascoreStats(MATCH_KEY, rawStats);
    expect(findStat(stats, 'pass_accuracy', 'home')?.value_decimal).toBeCloseTo(470 / 550);
  });

  it('prefers direct passAccuracy over derived', () => {
    const withDirect = { ...rawStats, passAccuracy: { home: '85%', away: '78%' } };
    const stats = normalizeSofascoreStats(MATCH_KEY, withDirect);
    expect(findStat(stats, 'pass_accuracy', 'home')?.value_decimal).toBeCloseTo(0.85);
  });
});

describe('normalizeEspnStats', () => {
  // Mimics ESPN's actual boxscore structure
  const rawData = {
    summary: {
      boxscore: {
        teams: [
          {
            team: { displayName: 'Arsenal' },
            statistics: [
              { name: 'possessionPct', displayValue: '58.3%' },
              { name: 'totalShots', displayValue: '16' },
              { name: 'shotsOnTarget', displayValue: '5' },
              { name: 'wonCorners', displayValue: '7' },
              { name: 'foulsCommitted', displayValue: '10' },
              { name: 'saves', displayValue: '4' },
            ],
          },
          {
            team: { displayName: 'Liverpool' },
            statistics: [
              { name: 'possessionPct', displayValue: '41.7%' },
              { name: 'totalShots', displayValue: '9' },
              { name: 'shotsOnTarget', displayValue: '3' },
              { name: 'wonCorners', displayValue: '4' },
              { name: 'foulsCommitted', displayValue: '13' },
              { name: 'saves', displayValue: '2' },
            ],
          },
        ],
      },
    },
  };

  it('resolves home/away by team name matching', () => {
    const stats = normalizeEspnStats(MATCH_KEY, rawData, 'Arsenal');
    expect(findStat(stats, 'possession', 'home')?.value_decimal).toBeCloseTo(0.583);
    expect(findStat(stats, 'possession', 'away')?.value_decimal).toBeCloseTo(0.417);
  });

  it('falls back to array order when no homeTeamName', () => {
    const stats = normalizeEspnStats(MATCH_KEY, rawData);
    // Without name match, first team = home
    expect(findStat(stats, 'shots_total', 'home')?.value_int).toBe(16);
    expect(findStat(stats, 'shots_total', 'away')?.value_int).toBe(9);
  });

  it('returns empty array for missing boxscore', () => {
    expect(normalizeEspnStats(MATCH_KEY, {})).toEqual([]);
    expect(normalizeEspnStats(MATCH_KEY, { summary: {} })).toEqual([]);
    expect(normalizeEspnStats(MATCH_KEY, { summary: { boxscore: { teams: [] } } })).toEqual([]);
  });
});

describe('normalizeFotmobStats', () => {
  // Mimics FotMob's actual nested structure
  const rawData = {
    pageProps: {
      content: {
        stats: {
          Periods: {
            All: {
              stats: [
                {
                  stats: [
                    { key: 'BallPossesion', stats: ['55%', '45%'] },
                    { key: 'total_shots', stats: [14, 9] },
                    { key: 'ShotsOnTarget', stats: [6, 3] },
                    { key: 'expected_goals', stats: ['1.92', '0.74'] },
                    { key: 'corners', stats: [7, 4] },
                    { key: 'Fouls', stats: [11, 13] },
                  ],
                },
                {
                  stats: [
                    { key: 'accurate_passes', stats: ['387 (88%)', '312 (82%)'] },
                    { key: 'Saves', stats: [2, 5] },
                    { key: 'Offsides', stats: [1, 3] },
                  ],
                },
              ],
            },
          },
        },
      },
    },
  };

  it('normalizes FotMob percentage possession to decimal', () => {
    const stats = normalizeFotmobStats(MATCH_KEY, rawData);
    expect(findStat(stats, 'possession', 'home')?.value_decimal).toBeCloseTo(0.55);
    expect(findStat(stats, 'possession', 'away')?.value_decimal).toBeCloseTo(0.45);
  });

  it('normalizes integer stats', () => {
    const stats = normalizeFotmobStats(MATCH_KEY, rawData);
    expect(findStat(stats, 'shots_total', 'home')?.value_int).toBe(14);
    expect(findStat(stats, 'corners', 'away')?.value_int).toBe(4);
    expect(findStat(stats, 'saves', 'away')?.value_int).toBe(5);
  });

  it('parses "387 (88%)" format for pass accuracy', () => {
    const stats = normalizeFotmobStats(MATCH_KEY, rawData);
    expect(findStat(stats, 'passes_completed', 'home')?.value_int).toBe(387);
    expect(findStat(stats, 'pass_accuracy', 'home')?.value_decimal).toBeCloseTo(0.88);
    expect(findStat(stats, 'passes_completed', 'away')?.value_int).toBe(312);
    expect(findStat(stats, 'pass_accuracy', 'away')?.value_decimal).toBeCloseTo(0.82);
  });

  it('returns empty array for missing data structures', () => {
    expect(normalizeFotmobStats(MATCH_KEY, {})).toEqual([]);
    expect(normalizeFotmobStats(MATCH_KEY, { pageProps: {} })).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Cross-source consistency: all normalizers produce the same stat_type names
// and value ranges, so the UI can render any source interchangeably.
// ─────────────────────────────────────────────────────────────────────────────

describe('cross-source consistency', () => {
  it('all sources normalize possession to 0-1 decimal range', () => {
    const fbref = normalizeFBrefStats(MATCH_KEY, { Possession: { home: '62%', away: '38%' } });
    const sofa = normalizeSofascoreStats(MATCH_KEY, { possession: { home: '62', away: '38' } });
    const espn = normalizeEspnStats(MATCH_KEY, {
      summary: {
        boxscore: {
          teams: [
            { team: { displayName: 'Home' }, statistics: [{ name: 'possessionPct', displayValue: '62%' }] },
            { team: { displayName: 'Away' }, statistics: [{ name: 'possessionPct', displayValue: '38%' }] },
          ],
        },
      },
    });
    const fotmob = normalizeFotmobStats(MATCH_KEY, {
      pageProps: { content: { stats: { Periods: { All: { stats: [{ stats: [{ key: 'BallPossesion', stats: ['62%', '38%'] }] }] } } } } },
    });

    for (const stats of [fbref, sofa, espn, fotmob]) {
      const home = findStat(stats, 'possession', 'home');
      expect(home?.value_decimal).toBeCloseTo(0.62);
      expect(home?.unit).toBe('percent');
    }
  });

  it('all sources use the same stat_type for shots on target', () => {
    const fbref = normalizeFBrefStats(MATCH_KEY, { SoT: { home: '5', away: '3' } });
    const sofa = normalizeSofascoreStats(MATCH_KEY, { shotsOnTarget: { home: '5', away: '3' } });

    expect(findStat(fbref, 'shots_on_target', 'home')?.value_int).toBe(5);
    expect(findStat(sofa, 'shots_on_target', 'home')?.value_int).toBe(5);
  });
});
