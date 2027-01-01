// etl/extractors/matches/espn.ts
// Extract match data from ESPN public scoreboard API (no auth required)

import { logger } from '@topbin/observability';
import type { Match } from '../../types';
import type { ExtractorResult, MatchExtractor } from '../types';
import { matchIdFromMatch } from '@topbin/matching';
import { fetchScoreboard, LEAGUE_SLUGS, COMPETITION_NAMES } from '@topbin/espn';

export class EspnMatchExtractor implements MatchExtractor {
  async extract(date: string): Promise<ExtractorResult<Match>> {
    const targetDate = new Date(date);
    const dateFrom = new Date(targetDate);
    dateFrom.setDate(dateFrom.getDate() - 2);
    const dateTo = new Date(targetDate);
    dateTo.setDate(dateTo.getDate() + 2);

    const dateFromStr = dateFrom.toISOString().split('T')[0].replace(/-/g, '');
    const dateToStr = dateTo.toISOString().split('T')[0].replace(/-/g, '');

    const allMatches: Match[] = [];
    const rawByLeague: Record<string, unknown> = {};

    // Deduplicate identical ESPN slugs (e.g. ZAP and SAPL both map to rsa.1 — prefer SAPL)
    const slugToCode = new Map<string, string>();
    for (const [code, slug] of Object.entries(LEAGUE_SLUGS)) {
      if (code === 'ZAP' && LEAGUE_SLUGS.SAPL === slug) continue;
      if (!slugToCode.has(slug)) slugToCode.set(slug, code);
    }
    const entries = [...slugToCode.entries()].map(([slug, code]) => [code, slug] as const);
    const results: PromiseSettledResult<Awaited<ReturnType<typeof fetchScoreboard>>>[] = [];
    const CONCURRENCY = 4;
    for (let i = 0; i < entries.length; i += CONCURRENCY) {
      const batch = entries.slice(i, i + CONCURRENCY);
      const batchResults = await Promise.allSettled(
        batch.map(([, slug]) => fetchScoreboard(slug, dateFromStr, dateToStr))
      );
      results.push(...batchResults);
    }

    const failures = results.filter(result => result.status === 'rejected');
    if (failures.length) {
      await logger.warn('espn:scoreboard_failed', {
        count: failures.length,
        error_message: String(failures[0].reason).slice(0, 240),
      });
    }

    for (let i = 0; i < entries.length; i++) {
      const [code] = entries[i];
      const result = results[i];
      if (result.status !== 'fulfilled') continue;

      const events = result.value;
      rawByLeague[code] = events;

      for (const ev of events) {
        // Prefer full displayName over single-word shortName (e.g. "Orlando City" vs "Orlando",
        // "Portland Timbers" vs "Portland") so cross-source namesMatch() and canonical keys align.
        const homeTeam = ev.home.name || ev.home.shortName;
        const awayTeam = ev.away.name || ev.away.shortName;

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
          espn_match_id: ev.id,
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
