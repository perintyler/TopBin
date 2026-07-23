// etl/extractors/matches/espn.ts
// Extract match data from ESPN public scoreboard API (no auth required)

import type { Match } from '../../types';
import type { ExtractorResult, MatchExtractor } from '../types';
import { matchIdFromMatch } from '@topbin/matching';
import { fetchScoreboard, LEAGUE_SLUGS, COMPETITION_NAMES } from '@topbin/espn';

export class EspnMatchExtractor implements MatchExtractor {
  async extract(date: string): Promise<ExtractorResult<Match>> {
    const targetDate = new Date(date);
    const dateFrom = new Date(targetDate);
    dateFrom.setDate(dateFrom.getDate() - 3);
    const dateTo = new Date(targetDate);
    dateTo.setDate(dateTo.getDate() + 4);

    const dateFromStr = dateFrom.toISOString().split('T')[0].replace(/-/g, '');
    const dateToStr = dateTo.toISOString().split('T')[0].replace(/-/g, '');

    const allMatches: Match[] = [];
    const rawByLeague: Record<string, unknown> = {};

    const entries = Object.entries(LEAGUE_SLUGS);
    const results = await Promise.allSettled(
      entries.map(([, slug]) => fetchScoreboard(slug, dateFromStr, dateToStr))
    );

    for (let i = 0; i < entries.length; i++) {
      const [code] = entries[i];
      const result = results[i];
      if (result.status !== 'fulfilled') continue;

      const events = result.value;
      rawByLeague[code] = events;

      for (const ev of events) {
        const homeTeam = ev.home.shortName || ev.home.name;
        const awayTeam = ev.away.shortName || ev.away.name;

        const matchKey = matchIdFromMatch({
          homeTeam,
          awayTeam,
          utcDate: ev.date,
          competitionCode: code,
        });

        allMatches.push({
          match_key: matchKey,
          home_team: homeTeam,
          away_team: awayTeam,
          home_score: ev.home.score ?? null,
          away_score: ev.away.score ?? null,
          competition: COMPETITION_NAMES[code] || code,
          competition_code: code,
          status: mapEspnStatus(ev.status, ev.completed),
          utc_date: ev.date,
        });
      }
    }

    return {
      data: allMatches,
      raw: rawByLeague,
      source: 'espn',
      extractedAt: new Date().toISOString(),
    };
  }
}

function mapEspnStatus(status: string, completed: boolean): Match['status'] {
  if (completed) return 'FINISHED';
  const s = status.toUpperCase();
  if (s === 'STATUS_IN_PROGRESS' || s === 'STATUS_HALFTIME') return 'LIVE';
  if (s === 'STATUS_POSTPONED' || s === 'STATUS_CANCELED' || s === 'STATUS_SUSPENDED')
    return 'POSTPONED';
  return 'SCHEDULED';
}
