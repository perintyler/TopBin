import type { StatsExtractor, ExtractorResult } from '../types';
import { namesMatch } from '@topbin/matching';
import { EspnClient, LEAGUE_SLUGS } from '@topbin/espn';

export { LEAGUE_SLUGS };

const client = new EspnClient();

async function findEspnEvent(
  match: { homeTeam: string; awayTeam: string; utcDate: string; competitionCode: string; homeScore?: number; awayScore?: number },
): Promise<string | null> {
  const leagueSlug = LEAGUE_SLUGS[match.competitionCode];
  if (!leagueSlug) return null;

  const d = new Date(match.utcDate.split('T')[0] + 'T12:00:00Z');
  const dayBefore = new Date(d.getTime() - 86400000).toISOString().split('T')[0];
  const dayAfter = new Date(d.getTime() + 86400000).toISOString().split('T')[0];

  // Fetch scoreboard for a 3-day window to handle timezone edge cases
  const matchDay = d.toISOString().split('T')[0];
  const [events, eventsDay, events2] = await Promise.all([
    client.getScoreboard(leagueSlug, dayBefore),
    client.getScoreboard(leagueSlug, matchDay),
    client.getScoreboard(leagueSlug, dayAfter),
  ]);
  const allEvents = [...events, ...eventsDay, ...events2];

  const candidates: string[] = [];
  let nameOnlyMatch: string | null = null;
  for (const event of allEvents) {
    const comp = event.competitions[0];
    if (!comp) continue;
    const home = comp.competitors.find((c) => c.homeAway === 'home');
    const away = comp.competitors.find((c) => c.homeAway === 'away');
    if (!home || !away) continue;
    candidates.push(`${home.team.displayName} vs ${away.team.displayName}`);
    const homeNameMatch = namesMatch(home.team.displayName, match.homeTeam) || namesMatch(home.team.shortDisplayName, match.homeTeam);
    const awayNameMatch = namesMatch(away.team.displayName, match.awayTeam) || namesMatch(away.team.shortDisplayName, match.awayTeam);
    if (!homeNameMatch || !awayNameMatch) continue;

    // Use score as tiebreaker when available (e.g. same teams playing twice in a window)
    if (match.homeScore != null && match.awayScore != null && home.score != null && away.score != null) {
      if (parseInt(home.score) === match.homeScore && parseInt(away.score) === match.awayScore) {
        return event.id; // Score-verified match — highest confidence
      }
      nameOnlyMatch = nameOnlyMatch ?? event.id; // Keep as fallback
    } else {
      return event.id; // No scores to verify, name match is sufficient
    }
  }

  // Fall back to name-only match if score verification didn't find an exact match
  if (nameOnlyMatch) return nameOnlyMatch;

  if (candidates.length > 0) {
    console.log(`[ESPN] No match for "${match.homeTeam} vs ${match.awayTeam}" among ${candidates.length} events: ${candidates.join(', ')}`);
  } else {
    console.log(`[ESPN] No events found for ${match.competitionCode} on ${match.utcDate.split('T')[0]}`);
  }
  return null;
}

export class EspnExtractor implements StatsExtractor {
  async extract(
    matchKey: string,
    match: { homeTeam: string; awayTeam: string; utcDate: string; competitionCode: string; homeScore?: number; awayScore?: number },
  ): Promise<ExtractorResult<unknown>> {
    const leagueSlug = LEAGUE_SLUGS[match.competitionCode];
    if (!leagueSlug) {
      return { data: [], raw: null, source: 'espn', extractedAt: new Date().toISOString() };
    }

    const eventId = await findEspnEvent(match);
    if (!eventId) {
      return { data: [], raw: null, source: 'espn', extractedAt: new Date().toISOString() };
    }

    const summaryData = await client.getSummary(leagueSlug, eventId);
    return {
      data: [{ eventId, summary: summaryData }],
      raw: summaryData,
      source: 'espn',
      extractedAt: new Date().toISOString(),
    };
  }
}
