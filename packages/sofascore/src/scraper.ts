// @topbin/sofascore — Sofascore scraper functions ported from dist/pipeline/services/sofascore-scraper.js

import { namesMatch } from '@topbin/matching';
import { TOURNAMENT_IDS } from './types.js';

const DELAY_MS = 2000;
const MAX_PER_RUN = 20;

// ============================================================
// Types
// ============================================================

export interface SofascoreMatchReference {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeScore?: number;
  awayScore?: number;
  competitionCode: string;
  utcDate: string;
}

export interface SofascoreMatchEvent {
  type: 'goal' | 'card' | 'subst';
  minute: number;
  extraMinute?: number;
  team: string;
  player: string;
  assist?: string;
  detail?: string;
}

export interface SofascoreMatchStatPair {
  home: string | number;
  away: string | number;
}

/** Minimal repository interface for Sofascore scraper operations */
export interface SofascoreRepository {
  getMatchesMissingStatsWithComp(limit: number): Promise<SofascoreMatchReference[]>;
  updateMatchStats(matchId: string, events: SofascoreMatchEvent[], statistics: Record<string, SofascoreMatchStatPair>): Promise<void>;
}

// ============================================================
// Internal helpers
// ============================================================

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

let lastRequestTime = 0;

async function sofaFetch(path: string): Promise<any> {
  const now = Date.now();
  const elapsed = now - lastRequestTime;
  if (elapsed < DELAY_MS) {
    await sleep(DELAY_MS - elapsed);
  }
  lastRequestTime = Date.now();

  const url = `https://api.sofascore.com/api/v1${path}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept': 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`Sofascore API ${res.status}: ${url}`);
  }
  return res.json();
}

// ============================================================
// Public API
// ============================================================

export async function findSofascoreEvent(match: SofascoreMatchReference): Promise<number | null> {
  const tournamentId = TOURNAMENT_IDS[match.competitionCode];
  if (!tournamentId) {
    console.log(`[sofascore] No tournament ID for ${match.competitionCode}`);
    return null;
  }

  const date = match.utcDate.split('T')[0];
  const data = await sofaFetch(`/sport/football/scheduled-events/${date}`);
  if (!data.events || data.events.length === 0) {
    console.log(`[sofascore] No events found for ${date}`);
    return null;
  }

  const tournamentEvents = data.events.filter(
    (e: any) => e.tournament?.uniqueTournament?.id === tournamentId,
  );
  if (tournamentEvents.length === 0) {
    console.log(`[sofascore] No events for tournament ${tournamentId} on ${date}`);
    return null;
  }

  for (const event of tournamentEvents) {
    if (!event.homeTeam?.name || !event.awayTeam?.name) continue;

    const homeMatch = namesMatch(event.homeTeam.name, match.homeTeam) || namesMatch(event.homeTeam.shortName || '', match.homeTeam);
    const awayMatch = namesMatch(event.awayTeam.name, match.awayTeam) || namesMatch(event.awayTeam.shortName || '', match.awayTeam);

    if (homeMatch && awayMatch) {
      if (match.homeScore !== undefined && match.awayScore !== undefined) {
        const sofaHome = event.homeScore?.current;
        const sofaAway = event.awayScore?.current;
        if (sofaHome !== undefined && sofaAway !== undefined && (sofaHome !== match.homeScore || sofaAway !== match.awayScore)) {
          console.log(`[sofascore] Score mismatch for ${match.homeTeam} vs ${match.awayTeam}: sofa ${sofaHome}-${sofaAway} vs db ${match.homeScore}-${match.awayScore}`);
        }
      }
      return event.id;
    }
  }

  console.log(`[sofascore] No team match for ${match.homeTeam} vs ${match.awayTeam} among ${tournamentEvents.length} events on ${date}`);
  return null;
}

export async function fetchIncidents(eventId: number, homeTeam: string, awayTeam: string): Promise<SofascoreMatchEvent[]> {
  const data = await sofaFetch(`/event/${eventId}/incidents`);
  if (!data.incidents) return [];

  const events: SofascoreMatchEvent[] = [];
  for (const inc of data.incidents) {
    const team = inc.isHome ? homeTeam : awayTeam;

    if (inc.incidentType === 'goal') {
      const detail = inc.incidentClass === 'penalty' ? 'Penalty'
        : inc.incidentClass === 'ownGoal' ? 'Own Goal'
          : 'Normal Goal';
      events.push({
        type: 'goal',
        minute: inc.time,
        ...(inc.addedTime ? { extraMinute: inc.addedTime } : {}),
        team,
        player: inc.player?.name || inc.player?.shortName || 'Unknown',
        ...(inc.assist1 ? { assist: inc.assist1.name || inc.assist1.shortName } : {}),
        detail,
      });
    } else if (inc.incidentType === 'card') {
      const detail = inc.incidentClass === 'red' ? 'Red Card'
        : inc.incidentClass === 'yellowRed' ? 'Red Card'
          : 'Yellow Card';
      events.push({
        type: 'card',
        minute: inc.time,
        ...(inc.addedTime ? { extraMinute: inc.addedTime } : {}),
        team,
        player: inc.player?.name || inc.player?.shortName || 'Unknown',
        detail,
      });
    } else if (inc.incidentType === 'substitution') {
      events.push({
        type: 'subst',
        minute: inc.time,
        ...(inc.addedTime ? { extraMinute: inc.addedTime } : {}),
        team,
        player: inc.playerIn?.name || inc.playerIn?.shortName || 'Unknown',
        detail: inc.playerOut?.name || inc.playerOut?.shortName || 'Unknown',
      });
    }
  }
  return events;
}

export async function fetchStatistics(eventId: number): Promise<Record<string, SofascoreMatchStatPair>> {
  const data = await sofaFetch(`/event/${eventId}/statistics`);
  if (!data.statistics) return {};

  const allPeriod = data.statistics.find((s: any) => s.period === 'ALL');
  if (!allPeriod) return {};

  const stats: Record<string, SofascoreMatchStatPair> = {};
  const statMap = new Map<string, { home: string; away: string; homeValue: number; awayValue: number }>();

  for (const group of allPeriod.groups) {
    for (const item of group.statisticsItems) {
      statMap.set(item.name, {
        home: item.home,
        away: item.away,
        homeValue: item.homeValue,
        awayValue: item.awayValue,
      });
    }
  }

  const possession = statMap.get('Ball possession');
  if (possession) stats.possession = { home: possession.home, away: possession.away };

  const shotsTotal = statMap.get('Total shots');
  if (shotsTotal) stats.shotsTotal = { home: shotsTotal.homeValue, away: shotsTotal.awayValue };

  const shotsOnGoal = statMap.get('Shots on target');
  if (shotsOnGoal) stats.shotsOnGoal = { home: shotsOnGoal.homeValue, away: shotsOnGoal.awayValue };

  const xG = statMap.get('Expected goals');
  if (xG) stats.xG = { home: xG.homeValue, away: xG.awayValue };

  const corners = statMap.get('Corner kicks');
  if (corners) stats.corners = { home: corners.homeValue, away: corners.awayValue };

  const fouls = statMap.get('Fouls');
  if (fouls) stats.fouls = { home: fouls.homeValue, away: fouls.awayValue };

  const offsides = statMap.get('Offsides');
  if (offsides) stats.offsides = { home: offsides.homeValue, away: offsides.awayValue };

  const passes = statMap.get('Passes');
  if (passes) stats.passes = { home: passes.homeValue, away: passes.awayValue };

  const passAccuracy = statMap.get('Passes %') || statMap.get('Accurate passes %');
  if (passAccuracy) stats.passAccuracy = { home: passAccuracy.home, away: passAccuracy.away };

  const saves = statMap.get('Goalkeeper saves');
  if (saves) stats.saves = { home: saves.homeValue, away: saves.awayValue };

  return stats;
}

export async function scrapeSofascoreForMissingMatches(repository: SofascoreRepository, limit?: number): Promise<{ scraped: number; enriched: number; errors: string[] }> {
  const missing = await repository.getMatchesMissingStatsWithComp(limit ?? MAX_PER_RUN);
  if (missing.length === 0) {
    console.log('[sofascore] No matches missing stats');
    return { scraped: 0, enriched: 0, errors: [] };
  }
  console.log(`[sofascore] Found ${missing.length} matches missing stats`);

  let scraped = 0;
  let enriched = 0;
  const errors: string[] = [];

  for (const match of missing) {
    try {
      console.log(`[sofascore] Looking up ${match.homeTeam} vs ${match.awayTeam} (${match.competitionCode}, ${match.utcDate.split('T')[0]})`);
      const eventId = await findSofascoreEvent(match);
      if (!eventId) {
        errors.push(`No Sofascore event: ${match.homeTeam} vs ${match.awayTeam}`);
        continue;
      }
      scraped++;
      console.log(`[sofascore] Found event ${eventId} for ${match.homeTeam} vs ${match.awayTeam}`);

      const [events, statistics] = await Promise.all([
        fetchIncidents(eventId, match.homeTeam, match.awayTeam),
        fetchStatistics(eventId),
      ]);

      const hasEvents = events.length > 0;
      const hasStats = Object.keys(statistics).length > 0;

      if (hasEvents || hasStats) {
        await repository.updateMatchStats(match.id, events, statistics);
        enriched++;
        console.log(`[sofascore] Enriched ${match.homeTeam} vs ${match.awayTeam}: ${events.length} events, ${Object.keys(statistics).length} stat categories`);
      } else {
        console.log(`[sofascore] No data from Sofascore for event ${eventId}`);
        errors.push(`No data: ${match.homeTeam} vs ${match.awayTeam} (event ${eventId})`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[sofascore] Error for ${match.homeTeam} vs ${match.awayTeam}: ${msg}`);
      errors.push(`Error: ${match.homeTeam} vs ${match.awayTeam}: ${msg}`);
    }
  }

  console.log(`[sofascore] Done: scraped ${scraped}, enriched ${enriched}`);
  return { scraped, enriched, errors };
}
