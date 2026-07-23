export interface MatchEvent {
  type: 'goal' | 'card' | 'subst';
  minute: number;
  extraMinute?: number;
  team: string;
  player: string;
  assist?: string;
  detail?: string; // 'Yellow Card', 'Red Card', 'Normal Goal', 'Penalty', 'Own Goal', etc.
}

export interface MatchStats {
  possession?: { home: string; away: string };
  shotsOnGoal?: { home: number; away: number };
  shotsOffTarget?: { home: number; away: number };
  shotsTotal?: { home: number; away: number };
  xG?: { home: number; away: number };
  corners?: { home: number; away: number };
  fouls?: { home: number; away: number };
  cards?: { home: number; away: number };
  passes?: { home: number; away: number };
  passAccuracy?: { home: string; away: string };
  saves?: { home: number; away: number };
  offsides?: { home: number; away: number };
}

export interface Highlight {
  id: string;
  token?: string;
  title: string;
  homeTeam: string;
  awayTeam: string;
  homeScore?: number;
  awayScore?: number;
  league: string;
  leagueCode?: string;
  videoUrl?: string;
  videoEmbed?: string;
  thumbnailUrl?: string;
  matchDate?: string;  // YYYY-MM-DD of the actual game
  matchKey?: string;   // canonical match key for joining to matches table
  publishedAt: string;
  source: 'api-football' | 'reddit' | 'twitter' | 'youtube' | 'youtube-shorts' | 'espn' | 'scorebat';
  duration?: string;
  durationSeconds?: number;
  views?: number;
  watched?: boolean;
  hearted?: boolean;
}

export interface MatchResult {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
  competition: string;
  competitionCode: string;
  matchday?: number;
  status: string;
  utcDate: string;
  events?: MatchEvent[];
  statistics?: MatchStats;
}

export const LEAGUE_MAP: Record<string, string> = {
  'Premier League': 'PL',
  'La Liga': 'PD',
  'Primera Division': 'PD',
  'Bundesliga': 'BL1',
  '2. Bundesliga': 'BL2',
  'Serie A': 'SA',
  'Ligue 1': 'FL1',
  'Champions League': 'CL',
  'UEFA Champions League': 'CL',
  'Europa League': 'EL',
  'UEFA Europa League': 'EL',
  'UEFA Europa Conference League': 'UECL',
  'Championship': 'ELC',
  'EFL Championship': 'ELC',
  'League One': 'EL1',
  'FIFA World Cup': 'WC',
  'MLS': 'MLS',
  'Copa Libertadores': 'CLI',
  'CONMEBOL Libertadores': 'CLI',
  'Eredivisie': 'DED',
  'Primeira Liga': 'PPL',
  'Liga Portugal': 'PPL',
  'Campeonato Brasileiro Série A': 'BSA',
  'Super Lig': 'TSL',
  'Süper Lig': 'TSL',
  'Ekstraklasa': 'EPL',
  'Czech First League': 'CFL',
  'Saudi Pro League': 'SPL',
  '3. Bundesliga': 'BL3',
  'J. League': 'JJL',
  'J-League': 'JJL',
  'Liga Profesional': 'ASL',
  'Primera División (Argentina)': 'ASL',
  'International Friendly': 'INT',
  'FIFA Friendly': 'INT',
  'Club Friendly': 'INT',
  'UEFA Nations League': 'UNL',
  'Nations League': 'UNL',
  'World Cup Qualifying': 'WCQ',
  'FIFA World Cup Qualifying': 'WCQ',
  'World Cup Qualifiers - UEFA': 'WCQ',
  'CONCACAF Nations League': 'CONCACAF_NL',
};

export const COMPETITION_NAMES: Record<string, string> = {
  PL: 'Premier League',
  PD: 'La Liga',
  BL1: 'Bundesliga',
  BL2: '2. Bundesliga',
  SA: 'Serie A',
  FL1: 'Ligue 1',
  CL: 'Champions League',
  EL: 'Europa League',
  UECL: 'Conference League',
  ELC: 'Championship',
  EL1: 'League One',
  WC: 'FIFA World Cup',
  MLS: 'MLS',
  CLI: 'Copa Libertadores',
  DED: 'Eredivisie',
  PPL: 'Primeira Liga',
  BSA: 'Série A (Brazil)',
  TSL: 'Süper Lig',
  EPL: 'Ekstraklasa',
  CFL: 'Czech First League',
  SPL: 'Saudi Pro League',
  BL3: '3. Bundesliga',
  JJL: 'J-League',
  ASL: 'Liga Profesional',
  SAPL: 'South African Premier League',
  ZAP: 'South African Premier League',
  LMX: 'Liga MX',
  INT: 'International Friendly',
  UNL: 'UEFA Nations League',
  WCQ: 'World Cup Qualifying',
  CONCACAF_NL: 'CONCACAF Nations League',
};
