// ── Camel-cased domain types (returned from row converters) ──────────────

export interface Highlight {
  id: string;
  matchSlug: string;
  title: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number | null;
  awayScore: number | null;
  league: string;
  leagueCode: string | null;
  videoUrl: string | null;
  videoEmbed: string | null;
  thumbnailUrl: string | null;
  matchDate: string | null;
  matchKey: string | null;
  publishedAt: string;
  source: string;
  watched: boolean;
  liked: boolean;
}

export interface HighlightInput {
  id: string;
  source: string;
  sourceAccount?: string | null;
  title: string;
  homeTeam: string;
  awayTeam: string;
  homeScore?: number | null;
  awayScore?: number | null;
  league: string;
  leagueCode?: string | null;
  videoUrl?: string | null;
  videoEmbed?: string | null;
  thumbnailUrl?: string | null;
  publishedAt: string;
  matchDate?: string | null;
  duration?: string;
  durationSeconds?: number | null;
}

export interface Match {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
  competition: string;
  competitionCode: string;
  matchday: number | null;
  status: string;
  utcDate: string;
  events?: unknown;
  statistics?: unknown;
}

export interface MatchInput {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
  competition: string;
  competitionCode: string;
  matchday?: number | null;
  status: string;
  utcDate: string;
  events?: unknown;
  statistics?: unknown;
}

export interface ETLRun {
  id: number;
  startedAt: string;
  completedAt: string | null;
  source: string;
  recordsFetched: number;
  recordsInserted: number;
  recordsUpdated: number;
  error: string | null;
  importId: number | null;
}

export interface ETLRunInput {
  source: string;
  recordsFetched: number;
  recordsInserted: number;
  recordsUpdated: number;
  error?: string | null;
}

export interface Import {
  id: number;
  startedAt: string;
  completedAt: string | null;
  trigger: string;
  summary: unknown;
}

export interface D1OutboxItem {
  id: number;
  tableName: string;
  op: string;
  opVersion: number;
  payload: unknown;
  priority: number;
  attempts: number;
  status: string;
  leaseExpiresAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  flushedAt: string | null;
}

export interface Story {
  id: string;
  highlightId: string;
  matchKey: string | null;
  narrative: string;
  keyMoments?: unknown;
  playerHighlights?: unknown;
  context: {
    newsArticles: unknown[];
    matchEvents?: unknown;
    statistics?: unknown;
  };
  generatedAt: string;
  model: string;
  tokensInput: number;
  tokensOutput: number;
}

export interface StoryInput {
  id: string;
  highlightId: string;
  matchKey?: string | null;
  narrative: string;
  keyMoments?: unknown;
  playerHighlights?: unknown;
  context: {
    newsArticles: unknown[];
    matchEvents?: unknown;
    statistics?: unknown;
  };
  generatedAt: string;
  model: string;
  tokensInput: number;
  tokensOutput: number;
}

export interface HighlightQueryOpts {
  requireVideo?: boolean;
  requireScore?: boolean;
  league?: string;
  since?: string;
  limit?: number;
}

export interface MatchQueryOpts {
  competition?: string;
  limit?: number;
}

export interface FootystatsRawInput {
  url: string;
  matchId?: string | null;
  pageType: string;
  leagueSlug?: string | null;
  homeTeam?: string | null;
  awayTeam?: string | null;
  content: string;
}

export interface FbrefRawInput {
  url: string;
  matchId?: string | null;
  pageType: string;
  competitionCode?: string | null;
  homeTeam?: string | null;
  awayTeam?: string | null;
  content: string;
}

// ── Raw SQLite row types (snake_case columns) ───────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface HighlightRow {
  id: string;
  match_slug: string;
  source: string;
  title: string;
  home_team: string;
  away_team: string;
  home_score: number | null;
  away_score: number | null;
  league: string;
  league_code: string | null;
  video_url: string | null;
  video_embed: string | null;
  thumbnail_url: string | null;
  published_at: string;
  fetched_at: string;
  raw_json: string | null;
  match_date: string | null;
  match_key: string | null;
  watched: number;
  liked: number;
  duration_seconds: number | null;
  import_id: number | null;
}

export interface MatchRow {
  id: string;
  home_team: string;
  away_team: string;
  home_score: number;
  away_score: number;
  competition: string;
  competition_code: string;
  matchday: number | null;
  status: string;
  utc_date: string;
  events: string | null;
  statistics: string | null;
  fetched_at: string;
  match_key: string | null;
  import_id: number | null;
}

export interface D1OutboxRow {
  id: number;
  table_name: string;
  op: string;
  op_version: number;
  payload_json: string;
  priority: number;
  attempts: number;
  status: string;
  lease_expires_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  flushed_at: string | null;
}

export interface ImportRow {
  id: number;
  started_at: string;
  completed_at: string | null;
  trigger: string;
  summary: string | null;
}

export interface ETLRunRow {
  id: number;
  started_at: string;
  completed_at: string | null;
  source: string;
  records_fetched: number;
  records_inserted: number;
  records_updated: number;
  error: string | null;
  import_id: number | null;
}

export interface FootystatsRawRow {
  id: number;
  url: string;
  match_id: string | null;
  page_type: string;
  league_slug: string | null;
  home_team: string | null;
  away_team: string | null;
  content: string;
  scraped_at: string;
  processed: number;
}

export interface FbrefRawRow {
  id: number;
  url: string;
  match_id: string | null;
  page_type: string;
  competition_code: string | null;
  home_team: string | null;
  away_team: string | null;
  content: string;
  scraped_at: string;
  processed: number;
}

export interface MetaRow {
  key: string;
  value: string;
}

export interface StoryRow {
  id: string;
  highlight_id: string;
  match_key: string | null;
  narrative: string;
  key_moments: string | null;
  player_highlights: string | null;
  news_articles: string | null;
  match_events: string | null;
  match_statistics: string | null;
  generated_at: string;
  model: string;
  tokens_input: number;
  tokens_output: number;
  created_at: string;
  updated_at: string;
}

// Row with joined story columns (prefixed with s_)
export interface HighlightWithStoryRow extends HighlightRow {
  s_id: string | null;
  s_narrative: string | null;
  s_key_moments: string | null;
  s_player_highlights: string | null;
  s_news_articles: string | null;
  s_match_events: string | null;
  s_match_statistics: string | null;
  s_generated_at: string | null;
  s_model: string | null;
  s_tokens_input: number | null;
  s_tokens_output: number | null;
}

// Row with joined match columns (prefixed with m_)
export interface HighlightWithMatchRow extends HighlightRow {
  m_id: string | null;
  m_home_team: string | null;
  m_away_team: string | null;
  m_home_score: number | null;
  m_away_score: number | null;
  m_competition: string | null;
  m_competition_code: string | null;
  m_matchday: number | null;
  m_status: string | null;
  m_utc_date: string | null;
  m_events: string | null;
  m_statistics: string | null;
}
