// etl/types/match.ts
export interface Match {
  match_key: string;
  home_team: string;
  away_team: string;
  home_score: number | null;
  away_score: number | null;
  competition: string;
  competition_code: string;
  status: 'SCHEDULED' | 'LIVE' | 'FINISHED' | 'POSTPONED';
  utc_date: string;
  espn_match_id?: string;
}
