import type { StatsExtractor, ExtractorResult } from '../types';
import { TOURNAMENT_IDS } from '@topbin/sofascore';
import type { SofaEvent, SofaStatPeriod, SofaIncident } from '@topbin/sofascore';
import { namesMatch } from '@topbin/matching';

const BASE_URL = 'https://api.sofascore.com/api/v1';

export type FetchJson = <T>(url: string) => Promise<T>;

async function findSofascoreEvent(
  fetchJson: FetchJson,
  match: { homeTeam: string; awayTeam: string; utcDate: string; competitionCode: string; homeScore?: number; awayScore?: number },
): Promise<number | null> {
  const tournamentId = TOURNAMENT_IDS[match.competitionCode];
  if (!tournamentId) return null;

  const date = match.utcDate.split('T')[0];
  const data = await fetchJson<{ events?: SofaEvent[] }>(
    `${BASE_URL}/sport/football/scheduled-events/${date}`,
  );
  const events = data.events ?? [];

  const tournamentEvents = events.filter(e => e.tournament?.uniqueTournament?.id === tournamentId);
  if (!tournamentEvents.length) return null;

  const candidates: string[] = [];
  let nameOnlyMatch: number | null = null;
  for (const event of tournamentEvents) {
    if (!event.homeTeam?.name || !event.awayTeam?.name) continue;
    candidates.push(`${event.homeTeam.name} vs ${event.awayTeam.name}`);
    const homeNameMatch = namesMatch(event.homeTeam.name, match.homeTeam) || namesMatch(event.homeTeam.shortName || '', match.homeTeam);
    const awayNameMatch = namesMatch(event.awayTeam.name, match.awayTeam) || namesMatch(event.awayTeam.shortName || '', match.awayTeam);
    if (!homeNameMatch || !awayNameMatch) continue;

    // Use score as tiebreaker when available (use != null to handle 0-0 draws)
    if (match.homeScore != null && match.awayScore != null && event.homeScore?.current != null && event.awayScore?.current != null) {
      if (event.homeScore.current === match.homeScore && event.awayScore.current === match.awayScore) {
        return event.id;
      }
      nameOnlyMatch = nameOnlyMatch ?? event.id;
    } else {
      return event.id;
    }
  }

  if (nameOnlyMatch) return nameOnlyMatch;

  console.log(`[SofaScore] No match for "${match.homeTeam} vs ${match.awayTeam}" among ${candidates.length} events: ${candidates.join(', ')}`);
  return null;
}

export class SofascoreExtractor implements StatsExtractor {
  private fetchJson: FetchJson;

  constructor(fetchJson: FetchJson) {
    this.fetchJson = fetchJson;
  }

  async extract(
    matchKey: string,
    match: { homeTeam: string; awayTeam: string; utcDate: string; competitionCode: string; homeScore?: number; awayScore?: number },
  ): Promise<ExtractorResult<unknown>> {
    const eventId = await findSofascoreEvent(this.fetchJson, match);
    if (!eventId) {
      return { data: [], raw: null, source: 'sofascore', extractedAt: new Date().toISOString() };
    }

    const [incidents, statistics] = await Promise.all([
      this.fetchJson<{ incidents?: SofaIncident[] }>(`${BASE_URL}/event/${eventId}/incidents`).then(d => d.incidents ?? []),
      this.fetchJson<{ statistics?: SofaStatPeriod[] }>(`${BASE_URL}/event/${eventId}/statistics`).then(d => d.statistics ?? []),
    ]);

    return {
      data: [{ eventId, incidents, statistics }],
      raw: { incidents, statistics },
      source: 'sofascore',
      extractedAt: new Date().toISOString(),
    };
  }
}
