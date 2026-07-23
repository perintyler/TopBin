// etl/extractors/matches/football-data.ts
// Extract match data from football-data.org API

import type { Match } from '../../types';
import type { ExtractorResult, MatchExtractor } from '../types';
import { matchIdFromMatch } from '@topbin/matching';

interface FootballDataEnv {
  FOOTBALL_DATA_API_KEY?: string;
}

const API_BASE = 'https://api.football-data.org/v4';

interface FDMatch {
  id: number;
  homeTeam: { name: string; shortName: string };
  awayTeam: { name: string; shortName: string };
  score: {
    fullTime: { home: number | null; away: number | null };
  };
  competition: { name: string; code: string };
  matchday: number;
  status: string;
  utcDate: string;
}

export class FootballDataExtractor implements MatchExtractor {
  constructor(private env: FootballDataEnv) {}

  async extract(date: string): Promise<ExtractorResult<Match>> {
    const apiKey = this.env.FOOTBALL_DATA_API_KEY;
    if (!apiKey) {
      return {
        data: [],
        raw: null,
        source: 'football-data',
        extractedAt: new Date().toISOString(),
      };
    }

    // Calculate date range (7 days around the target date)
    const targetDate = new Date(date);
    const dateFrom = new Date(targetDate);
    dateFrom.setDate(dateFrom.getDate() - 3);
    const dateTo = new Date(targetDate);
    dateTo.setDate(dateTo.getDate() + 4);

    const dateFromStr = dateFrom.toISOString().split('T')[0];
    const dateToStr = dateTo.toISOString().split('T')[0];

    const url = `${API_BASE}/matches?dateFrom=${dateFromStr}&dateTo=${dateToStr}`;

    const res = await fetch(url, {
      headers: { 'X-Auth-Token': apiKey },
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      throw new Error(`football-data.org error: ${res.status}`);
    }

    const rawData = (await res.json()) as { matches: FDMatch[] };
    const matches = (rawData.matches || []).map((m) => this.mapMatch(m));

    return {
      data: matches,
      raw: rawData,
      source: 'football-data',
      extractedAt: new Date().toISOString(),
    };
  }

  private mapMatch(m: FDMatch): Match {
    const homeTeam = m.homeTeam?.shortName || m.homeTeam?.name || 'Unknown';
    const awayTeam = m.awayTeam?.shortName || m.awayTeam?.name || 'Unknown';
    const competitionCode = m.competition?.code || '';
    const utcDate = m.utcDate;

    // Generate match key
    const matchKey = matchIdFromMatch({
      homeTeam,
      awayTeam,
      utcDate,
      competitionCode,
    });

    return {
      match_key: matchKey,
      home_team: homeTeam,
      away_team: awayTeam,
      home_score: m.score?.fullTime?.home ?? null,
      away_score: m.score?.fullTime?.away ?? null,
      competition: m.competition?.name || 'Unknown',
      competition_code: competitionCode,
      status: this.mapStatus(m.status),
      utc_date: m.utcDate,
    };
  }

  private mapStatus(status: string): Match['status'] {
    const upper = status.toUpperCase();
    if (upper === 'FINISHED' || upper === 'FINISHED_AET' || upper === 'FINISHED_PEN')
      return 'FINISHED';
    if (upper === 'IN_PLAY' || upper === 'PAUSED') return 'LIVE';
    if (upper === 'POSTPONED' || upper === 'SUSPENDED' || upper === 'CANCELLED')
      return 'POSTPONED';
    return 'SCHEDULED';
  }
}
