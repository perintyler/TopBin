export interface FotMobMatchListEntry {
  id: number;
  leagueId: number;
  home: { name: string; id: number };
  away: { name: string; id: number };
  status: {
    utcTime: string;
    finished: boolean;
    started: boolean;
    scoreStr?: string;
  };
}

export interface FotMobStat {
  title: string;
  key: string;
  stats: [string | number, string | number];
  format?: string;
  type?: string;
  highlighted?: 'home' | 'away' | 'equal';
}

export interface FotMobStatGroup {
  title: string;
  key: string;
  stats: FotMobStat[];
}

export interface FotMobMatchDetails {
  general: {
    matchId: string;
    matchName: string;
    matchRound: string;
    matchTimeUTCDate?: string;
    started: boolean;
    finished: boolean;
  };
  header: {
    teams: [
      { name: string; id: number; score: number; imageUrl?: string },
      { name: string; id: number; score: number; imageUrl?: string },
    ];
    status: {
      utcTime: string;
      finished: boolean;
      started: boolean;
    };
  };
  content?: {
    stats?: {
      Periods?: {
        All?: { stats: FotMobStatGroup[] };
        FirstHalf?: { stats: FotMobStatGroup[] };
        SecondHalf?: { stats: FotMobStatGroup[] };
      };
    };
    lineup?: unknown;
  };
}

export interface FotMobClientOptions {
  userAgent?: string;
  delayMs?: number;
}

export const LEAGUE_IDS: Record<string, number> = {
  PL: 47, SA: 55, PD: 87, FL1: 53, BL1: 54, BL2: 146, DED: 57,
  CL: 42, PPL: 61, EL: 73, UECL: 10216, ELC: 48, EL1: 108,
  TSL: 71, EPL: 196, CFL: 122, SPL: 536,
};
