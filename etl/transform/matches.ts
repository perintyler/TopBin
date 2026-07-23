// etl/transform/matches.ts
// Transform utilities for normalizing match data from different sources

import { Match } from '../types/match';

/**
 * Generate a standardized match key
 * Format: {competition_code}:{home_team}:{away_team}:{date}
 */
export function generateMatchKey(
  competitionCode: string,
  homeTeam: string,
  awayTeam: string,
  utcDate: string
): string {
  const date = utcDate.split('T')[0]; // Extract date part (YYYY-MM-DD)
  return `${competitionCode}:${homeTeam}:${awayTeam}:${date}`;
}

/**
 * Normalize team name for consistency
 */
export function normalizeTeamName(name: string): string {
  return name.trim();
}
