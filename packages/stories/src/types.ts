export interface StoryJob {
  matchKey: string;
  homeTeam: string;
  awayTeam: string;
  homeScore?: number;
  awayScore?: number;
  league: string;
  matchDate?: string;
  highlights: Array<{ id: string; title: string; source: string; url?: string }>;
}

export interface MatchData {
  events?: string;
}

export interface MatchStat {
  stat_type: string;
  team: string;
  value_decimal: number | null;
  value_int: number | null;
  value_text: string | null;
}

export interface StoryResult {
  matchKey: string;
  narrative: string;
  keyMoments: string[] | null;
  playerHighlights: Array<{ player: string; moment: string }> | null;
  tokensInput: number;
  tokensOutput: number;
  model: string;
}

export interface StorySaveResult {
  id: string;
  matchKey: string;
}

export interface GenerateStoryOpts {
  job: StoryJob;
  matchData: MatchData | null;
  matchStats: MatchStat[];
  anthropicApiKey: string;
  serperApiKey?: string;
  model?: string;
}

/** @deprecated Use GenerateStoryOpts with pre-fetched data instead */
export interface LegacyGenerateStoryOpts {
  job: StoryJob;
  db: D1Database;
  anthropicApiKey: string;
  serperApiKey?: string;
  model?: string;
}
