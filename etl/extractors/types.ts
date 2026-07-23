import type { Match } from '../types';

export interface ExtractorResult<T> {
  data: T[];
  raw: unknown;
  source: string;
  extractedAt: string;
}

export interface MatchExtractor {
  extract(date: string): Promise<ExtractorResult<Match>>;
}

export interface StatsExtractor {
  extract(matchKey: string, match: { homeTeam: string; awayTeam: string; utcDate: string; competitionCode: string; homeScore?: number; awayScore?: number }): Promise<ExtractorResult<unknown>>;
}
