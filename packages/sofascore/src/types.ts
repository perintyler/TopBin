export interface SofaTeam {
  name: string;
  slug: string;
  shortName: string;
  gender: string;
  id: number;
  userCount?: number;
  manager?: { name: string; shortName: string; id: number };
}

export interface SofaScore {
  current: number;
  display: number;
  period1: number;
  period2: number;
  normaltime: number;
}

export interface SofaEvent {
  id: number;
  customId: string;
  slug: string;
  homeTeam: SofaTeam;
  awayTeam: SofaTeam;
  homeScore: SofaScore;
  awayScore: SofaScore;
  status: { code: number; description: string; type: string };
  tournament: {
    name: string;
    slug: string;
    uniqueTournament?: { id: number; name: string };
  };
  season?: { id: number; name: string };
  roundInfo?: { round: number };
  startTimestamp: number;
  attendance?: number;
  venue?: { city: { name: string }; stadium: { name: string } };
  referee?: { name: string };
  hasXg?: boolean;
  hasEventPlayerStatistics?: boolean;
}

export interface SofaStatItem {
  name: string;
  home: string;
  away: string;
  homeValue: number;
  awayValue: number;
  renderType?: number;
  key?: string;
}

export interface SofaStatGroup {
  groupName: string;
  statisticsItems: SofaStatItem[];
}

export interface SofaStatPeriod {
  period: string;
  groups: SofaStatGroup[];
}

export interface SofaPlayer {
  name: string;
  shortName: string;
  slug: string;
  position: string;
  jerseyNumber: string;
  id: number;
  height?: number;
}

export interface SofaIncident {
  incidentType: 'goal' | 'card' | 'substitution' | 'period' | 'injuryTime';
  time: number;
  addedTime?: number;
  isHome?: boolean;
  player?: SofaPlayer;
  assist1?: SofaPlayer;
  playerIn?: SofaPlayer;
  playerOut?: SofaPlayer;
  incidentClass?: string;
  reason?: string;
  text?: string;
  homeScore?: number;
  awayScore?: number;
  length?: number;
}

export interface SofaClientOptions {
  userAgent?: string;
  delayMs?: number;
}

export const TOURNAMENT_IDS: Record<string, number> = {
  PL: 17, SA: 23, PD: 8, FL1: 34, BL1: 35, BL2: 44, DED: 37,
  CL: 7, PPL: 238, EL: 679, UECL: 17015, ELC: 18, EL1: 24,
  CLI: 384, BSA: 325, TSL: 52, EPL: 202, CFL: 172, SPL: 955,
  ASL: 155, MLS: 242, JJL: 196,
};
