// etl/transform/stats.ts
// Transform utilities for normalizing stats from different sources

import { Stat } from '../types/stat';
import { namesMatch } from '@topbin/matching';

/**
 * Parse percentage string to decimal (0.0-1.0)
 * Examples: "62%" -> 0.62, "45.5%" -> 0.455
 */
export function parsePercentage(value: string | number): number {
  if (typeof value === 'number') return value;
  const cleaned = value.replace('%', '').trim();
  return parseFloat(cleaned) / 100;
}

/**
 * Parse integer value
 */
export function parseInt(value: string | number): number {
  if (typeof value === 'number') return value;
  return Number.parseInt(value, 10);
}

/**
 * Parse decimal value (for xG, ratings, etc.)
 */
export function parseDecimal(value: string | number): number {
  if (typeof value === 'number') return value;
  return parseFloat(value);
}

/**
 * Calculate pass accuracy from completed/attempted
 */
export function calculatePassAccuracy(completed: number, attempted: number): number {
  if (attempted === 0) return 0;
  return completed / attempted;
}

/**
 * Calculate shot accuracy from on_target/total
 */
export function calculateShotAccuracy(onTarget: number, total: number): number {
  if (total === 0) return 0;
  return onTarget / total;
}

/**
 * Normalize FBref stats to standard format
 */
export function normalizeFBrefStats(
  matchKey: string,
  rawStats: Record<string, { home: string | number; away: string | number }>
): Stat[] {
  const stats: Stat[] = [];

  // Possession
  if (rawStats.Possession) {
    stats.push({
      match_key: matchKey,
      stat_type: 'possession',
      team: 'home',
      value_decimal: parsePercentage(rawStats.Possession.home),
      unit: 'percent',
      source: 'fbref',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'possession',
      team: 'away',
      value_decimal: parsePercentage(rawStats.Possession.away),
      unit: 'percent',
      source: 'fbref',
    });
  }

  // Shots
  if (rawStats.Sh) {
    stats.push({
      match_key: matchKey,
      stat_type: 'shots_total',
      team: 'home',
      value_int: parseInt(rawStats.Sh.home),
      unit: 'count',
      source: 'fbref',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'shots_total',
      team: 'away',
      value_int: parseInt(rawStats.Sh.away),
      unit: 'count',
      source: 'fbref',
    });
  }

  // Shots on Target
  if (rawStats.SoT) {
    stats.push({
      match_key: matchKey,
      stat_type: 'shots_on_target',
      team: 'home',
      value_int: parseInt(rawStats.SoT.home),
      unit: 'count',
      source: 'fbref',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'shots_on_target',
      team: 'away',
      value_int: parseInt(rawStats.SoT.away),
      unit: 'count',
      source: 'fbref',
    });
  }

  // Expected Goals (xG)
  if (rawStats.xG) {
    stats.push({
      match_key: matchKey,
      stat_type: 'xg',
      team: 'home',
      value_decimal: parseDecimal(rawStats.xG.home),
      unit: 'xg',
      source: 'fbref',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'xg',
      team: 'away',
      value_decimal: parseDecimal(rawStats.xG.away),
      unit: 'xg',
      source: 'fbref',
    });
  }

  // Pass Accuracy (calculate from Cmp and Att)
  if (rawStats.Cmp && rawStats.Att) {
    const homeCompleted = parseInt(rawStats.Cmp.home);
    const homeAttempted = parseInt(rawStats.Att.home);
    const awayCompleted = parseInt(rawStats.Cmp.away);
    const awayAttempted = parseInt(rawStats.Att.away);

    stats.push({
      match_key: matchKey,
      stat_type: 'passes_completed',
      team: 'home',
      value_int: homeCompleted,
      unit: 'count',
      source: 'fbref',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'passes_total',
      team: 'home',
      value_int: homeAttempted,
      unit: 'count',
      source: 'fbref',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'pass_accuracy',
      team: 'home',
      value_decimal: calculatePassAccuracy(homeCompleted, homeAttempted),
      unit: 'percent',
      source: 'fbref',
    });

    stats.push({
      match_key: matchKey,
      stat_type: 'passes_completed',
      team: 'away',
      value_int: awayCompleted,
      unit: 'count',
      source: 'fbref',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'passes_total',
      team: 'away',
      value_int: awayAttempted,
      unit: 'count',
      source: 'fbref',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'pass_accuracy',
      team: 'away',
      value_decimal: calculatePassAccuracy(awayCompleted, awayAttempted),
      unit: 'percent',
      source: 'fbref',
    });
  }

  // Fouls
  if (rawStats.Fls) {
    stats.push({
      match_key: matchKey,
      stat_type: 'fouls',
      team: 'home',
      value_int: parseInt(rawStats.Fls.home),
      unit: 'count',
      source: 'fbref',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'fouls',
      team: 'away',
      value_int: parseInt(rawStats.Fls.away),
      unit: 'count',
      source: 'fbref',
    });
  }

  // Yellow Cards
  if (rawStats.CrdY) {
    stats.push({
      match_key: matchKey,
      stat_type: 'yellow_cards',
      team: 'home',
      value_int: parseInt(rawStats.CrdY.home),
      unit: 'count',
      source: 'fbref',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'yellow_cards',
      team: 'away',
      value_int: parseInt(rawStats.CrdY.away),
      unit: 'count',
      source: 'fbref',
    });
  }

  // Red Cards
  if (rawStats.CrdR) {
    stats.push({
      match_key: matchKey,
      stat_type: 'red_cards',
      team: 'home',
      value_int: parseInt(rawStats.CrdR.home),
      unit: 'count',
      source: 'fbref',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'red_cards',
      team: 'away',
      value_int: parseInt(rawStats.CrdR.away),
      unit: 'count',
      source: 'fbref',
    });
  }

  return stats;
}

/**
 * Normalize Sofascore stats to standard format
 */
export function normalizeSofascoreStats(
  matchKey: string,
  rawStats: Record<string, { home: string | number; away: string | number }>
): Stat[] {
  const stats: Stat[] = [];

  // Sofascore returns possession as integer percentage (e.g., "61")
  if (rawStats.possession) {
    stats.push({
      match_key: matchKey,
      stat_type: 'possession',
      team: 'home',
      value_decimal: parseInt(rawStats.possession.home) / 100,
      unit: 'percent',
      source: 'sofascore',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'possession',
      team: 'away',
      value_decimal: parseInt(rawStats.possession.away) / 100,
      unit: 'percent',
      source: 'sofascore',
    });
  }

  // Total shots
  if (rawStats.totalShots) {
    stats.push({
      match_key: matchKey,
      stat_type: 'shots_total',
      team: 'home',
      value_int: parseInt(rawStats.totalShots.home),
      unit: 'count',
      source: 'sofascore',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'shots_total',
      team: 'away',
      value_int: parseInt(rawStats.totalShots.away),
      unit: 'count',
      source: 'sofascore',
    });
  }

  // Shots on target
  if (rawStats.shotsOnTarget) {
    stats.push({
      match_key: matchKey,
      stat_type: 'shots_on_target',
      team: 'home',
      value_int: parseInt(rawStats.shotsOnTarget.home),
      unit: 'count',
      source: 'sofascore',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'shots_on_target',
      team: 'away',
      value_int: parseInt(rawStats.shotsOnTarget.away),
      unit: 'count',
      source: 'sofascore',
    });
  }

  // Expected goals
  if (rawStats.expectedGoals) {
    stats.push({
      match_key: matchKey,
      stat_type: 'xg',
      team: 'home',
      value_decimal: parseDecimal(rawStats.expectedGoals.home),
      unit: 'xg',
      source: 'sofascore',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'xg',
      team: 'away',
      value_decimal: parseDecimal(rawStats.expectedGoals.away),
      unit: 'xg',
      source: 'sofascore',
    });
  }

  // Corners
  if (rawStats.cornerKicks) {
    stats.push({
      match_key: matchKey,
      stat_type: 'corners',
      team: 'home',
      value_int: parseInt(rawStats.cornerKicks.home),
      unit: 'count',
      source: 'sofascore',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'corners',
      team: 'away',
      value_int: parseInt(rawStats.cornerKicks.away),
      unit: 'count',
      source: 'sofascore',
    });
  }

  // Fouls
  if (rawStats.fouls) {
    stats.push({
      match_key: matchKey,
      stat_type: 'fouls',
      team: 'home',
      value_int: parseInt(rawStats.fouls.home),
      unit: 'count',
      source: 'sofascore',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'fouls',
      team: 'away',
      value_int: parseInt(rawStats.fouls.away),
      unit: 'count',
      source: 'sofascore',
    });
  }

  // Offsides
  if (rawStats.offsides) {
    stats.push({
      match_key: matchKey,
      stat_type: 'offsides',
      team: 'home',
      value_int: parseInt(rawStats.offsides.home),
      unit: 'count',
      source: 'sofascore',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'offsides',
      team: 'away',
      value_int: parseInt(rawStats.offsides.away),
      unit: 'count',
      source: 'sofascore',
    });
  }

  // Passes
  if (rawStats.passes) {
    stats.push({
      match_key: matchKey,
      stat_type: 'passes_total',
      team: 'home',
      value_int: parseInt(rawStats.passes.home),
      unit: 'count',
      source: 'sofascore',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'passes_total',
      team: 'away',
      value_int: parseInt(rawStats.passes.away),
      unit: 'count',
      source: 'sofascore',
    });
  }

  // Pass accuracy — use direct percentage if available, otherwise derive from accurate/total passes
  if (rawStats.passAccuracy) {
    stats.push({
      match_key: matchKey,
      stat_type: 'pass_accuracy',
      team: 'home',
      value_decimal: parsePercentage(rawStats.passAccuracy.home),
      unit: 'percent',
      source: 'sofascore',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'pass_accuracy',
      team: 'away',
      value_decimal: parsePercentage(rawStats.passAccuracy.away),
      unit: 'percent',
      source: 'sofascore',
    });
  } else if (rawStats.accuratePasses && rawStats.passes) {
    const hAcc = parseInt(rawStats.accuratePasses.home);
    const hTotal = parseInt(rawStats.passes.home);
    const aAcc = parseInt(rawStats.accuratePasses.away);
    const aTotal = parseInt(rawStats.passes.away);
    if (hTotal > 0) {
      stats.push({
        match_key: matchKey,
        stat_type: 'pass_accuracy',
        team: 'home',
        value_decimal: hAcc / hTotal,
        unit: 'percent',
        source: 'sofascore',
      });
    }
    if (aTotal > 0) {
      stats.push({
        match_key: matchKey,
        stat_type: 'pass_accuracy',
        team: 'away',
        value_decimal: aAcc / aTotal,
        unit: 'percent',
        source: 'sofascore',
      });
    }
  }

  // Saves
  if (rawStats.saves) {
    stats.push({
      match_key: matchKey,
      stat_type: 'saves',
      team: 'home',
      value_int: parseInt(rawStats.saves.home),
      unit: 'count',
      source: 'sofascore',
    });
    stats.push({
      match_key: matchKey,
      stat_type: 'saves',
      team: 'away',
      value_int: parseInt(rawStats.saves.away),
      unit: 'count',
      source: 'sofascore',
    });
  }

  return stats;
}

/**
 * Normalize ESPN stats to standard format
 * ESPN summary boxscore provides teams[].statistics[] arrays
 */
export function normalizeEspnStats(
  matchKey: string,
  rawData: any,
  homeTeamName?: string,
): Stat[] {
  const stats: Stat[] = [];
  const summary = rawData?.summary || rawData;
  const teams = summary?.boxscore?.teams;
  if (!teams || teams.length < 2) return stats;

  // Resolve home/away - ESPN puts them in order or labels via team name
  let homeStats: any[] = [];
  let awayStats: any[] = [];

  if (homeTeamName) {
    for (const t of teams) {
      const name = t.team?.displayName || '';
      if (namesMatch(name, homeTeamName)) {
        homeStats = t.statistics || [];
      } else {
        awayStats = t.statistics || [];
      }
    }
  }
  // Fallback: first = home, second = away
  if (homeStats.length === 0 && awayStats.length === 0) {
    homeStats = teams[0]?.statistics || [];
    awayStats = teams[1]?.statistics || [];
  }

  const homeLookup = new Map(homeStats.map((s: any) => [s.name, s.displayValue]));
  const awayLookup = new Map(awayStats.map((s: any) => [s.name, s.displayValue]));

  const ESPN_STAT_MAP: Record<string, { statType: string; unit: string; parse: 'int' | 'decimal' | 'percent' }> = {
    possessionPct: { statType: 'possession', unit: 'percent', parse: 'percent' },
    possession: { statType: 'possession', unit: 'percent', parse: 'percent' },
    totalShots: { statType: 'shots_total', unit: 'count', parse: 'int' },
    shotsOnTarget: { statType: 'shots_on_target', unit: 'count', parse: 'int' },
    wonCorners: { statType: 'corners', unit: 'count', parse: 'int' },
    cornerKicks: { statType: 'corners', unit: 'count', parse: 'int' },
    foulsCommitted: { statType: 'fouls', unit: 'count', parse: 'int' },
    totalPasses: { statType: 'passes_total', unit: 'count', parse: 'int' },
    passingAccuracy: { statType: 'pass_accuracy', unit: 'percent', parse: 'percent' },
    passPct: { statType: 'pass_accuracy', unit: 'percent', parse: 'percent' },
    saves: { statType: 'saves', unit: 'count', parse: 'int' },
    offsides: { statType: 'offsides', unit: 'count', parse: 'int' },
  };

  for (const [espnName, mapping] of Object.entries(ESPN_STAT_MAP)) {
    const homeVal = homeLookup.get(espnName);
    const awayVal = awayLookup.get(espnName);
    if (homeVal === undefined || awayVal === undefined) continue;

    for (const [val, team] of [[homeVal, 'home'], [awayVal, 'away']] as const) {
      const stat: Stat = {
        match_key: matchKey,
        stat_type: mapping.statType,
        team,
        unit: mapping.unit,
        source: 'espn',
      };
      if (mapping.parse === 'int') {
        stat.value_int = Number.parseInt(String(val), 10) || 0;
      } else if (mapping.parse === 'decimal') {
        stat.value_decimal = parseFloat(String(val)) || 0;
      } else if (mapping.parse === 'percent') {
        const numVal = parseFloat(String(val).replace('%', ''));
        stat.value_decimal = numVal > 1 ? numVal / 100 : numVal;
      }
      stats.push(stat);
    }
  }

  return stats;
}

/**
 * Normalize FotMob stats to standard format
 * FotMob page props have content.stats.Periods.All.stats
 */
export function normalizeFotmobStats(
  matchKey: string,
  rawData: any,
): Stat[] {
  const stats: Stat[] = [];
  const pageProps = rawData?.pageProps || rawData;
  const periods = pageProps?.content?.stats?.Periods;
  if (!periods) return stats;

  const allStats: any[] = periods.All?.stats || [];

  const FOTMOB_STAT_MAP: Record<string, { statType: string; unit: string; parse: 'int' | 'decimal' | 'percent' }> = {
    'BallPossesion': { statType: 'possession', unit: 'percent', parse: 'percent' }, // FotMob's own typo (missing 's')
    'total_shots': { statType: 'shots_total', unit: 'count', parse: 'int' },
    'ShotsOnTarget': { statType: 'shots_on_target', unit: 'count', parse: 'int' },
    'expected_goals': { statType: 'xg', unit: 'xg', parse: 'decimal' },
    'corners': { statType: 'corners', unit: 'count', parse: 'int' },
    'Corners': { statType: 'corners', unit: 'count', parse: 'int' },
    'fouls': { statType: 'fouls', unit: 'count', parse: 'int' },
    'Fouls': { statType: 'fouls', unit: 'count', parse: 'int' },
    'saves': { statType: 'saves', unit: 'count', parse: 'int' },
    'Saves': { statType: 'saves', unit: 'count', parse: 'int' },
    'Offsides': { statType: 'offsides', unit: 'count', parse: 'int' },
  };

  for (const section of allStats) {
    for (const stat of section.stats || []) {
      const [home, away] = stat.stats || [];
      if (home === undefined || away === undefined) continue;

      const mapping = FOTMOB_STAT_MAP[stat.key];
      if (!mapping) continue;

      for (const [val, team] of [[home, 'home'], [away, 'away']] as const) {
        const s: Stat = {
          match_key: matchKey,
          stat_type: mapping.statType,
          team,
          unit: mapping.unit,
          source: 'fotmob',
        };
        if (mapping.parse === 'int') {
          s.value_int = Number.parseInt(String(val), 10) || 0;
        } else if (mapping.parse === 'decimal') {
          s.value_decimal = parseFloat(String(val)) || 0;
        } else if (mapping.parse === 'percent') {
          const numVal = parseFloat(String(val).replace('%', ''));
          s.value_decimal = numVal > 1 ? numVal / 100 : numVal;
        }
        stats.push(s);
      }
    }
  }

  // Also extract pass accuracy if available
  for (const section of allStats) {
    for (const stat of section.stats || []) {
      if (stat.key !== 'accurate_passes') continue;
      const [home, away] = stat.stats || [];
      if (!home || !away) continue;
      // Format: "387 (88%)" — extract count and percentage
      for (const [val, team] of [[home, 'home'], [away, 'away']] as const) {
        const countMatch = String(val).match(/(\d+)/);
        const pctMatch = String(val).match(/\((\d+)%?\)/);
        if (countMatch) {
          stats.push({
            match_key: matchKey, stat_type: 'passes_completed', team,
            value_int: Number.parseInt(countMatch[1], 10), unit: 'count', source: 'fotmob',
          });
        }
        if (pctMatch) {
          stats.push({
            match_key: matchKey, stat_type: 'pass_accuracy', team,
            value_decimal: Number.parseInt(pctMatch[1], 10) / 100, unit: 'percent', source: 'fotmob',
          });
        }
      }
    }
  }

  return stats;
}
