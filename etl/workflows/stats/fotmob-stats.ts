// etl/workflows/stats/fotmob-stats.ts
// Fotmob stats workflow — uses Cloudflare Browser Rendering to bypass IP blocking

import { WorkflowEntrypoint, WorkflowStep, WorkflowEvent } from 'cloudflare:workers';
import type { StatsWorkflowParams } from '../../types/workflow';
import { D1Storage } from '../../storage/d1';
import { R2Storage } from '../../storage/r2';
import { FotmobExtractor } from '../../extractors/stats/fotmob';
import type { FetchPageProps } from '../../extractors/stats/fotmob';
import { normalizeFotmobStats } from '../../transform/stats';
import type { Stat } from '../../types/stat';
import { browserFetchPageProps } from '../../browser/fetch';
import { logger } from '@topbin/observability';

interface Env {
  DB: D1Database;
  ETL_RAW_DATA: R2Bucket;
  BROWSER_FETCH: Fetcher;
  AXIOM_API_TOKEN?: string;
  ENVIRONMENT?: string;
}

/** Build summary statistics object from normalized stats */
function buildStatisticsSummary(stats: Stat[]): Record<string, any> {
  const statistics: Record<string, any> = {};
  for (const stat of stats) {
    const team = stat.team === 'home' ? 'home' : 'away';
    if (stat.stat_type === 'possession') {
      if (!statistics.possession) statistics.possession = {};
      statistics.possession[team] = `${(stat.value_decimal! * 100).toFixed(0)}%`;
    } else if (stat.stat_type === 'xg') {
      if (!statistics.xG) statistics.xG = {};
      statistics.xG[team] = stat.value_decimal;
    } else if (stat.stat_type === 'shots_total') {
      if (!statistics.shotsTotal) statistics.shotsTotal = {};
      statistics.shotsTotal[team] = stat.value_int;
    } else if (stat.stat_type === 'shots_on_target') {
      if (!statistics.shotsOnGoal) statistics.shotsOnGoal = {};
      statistics.shotsOnGoal[team] = stat.value_int;
    }
  }
  return statistics;
}

export class FotmobStatsWorkflow extends WorkflowEntrypoint<Env, StatsWorkflowParams> {
  async run(event: WorkflowEvent<StatsWorkflowParams>, step: WorkflowStep) {
    const { matchKey } = event.payload;

    logger.configure(this.env);
    logger.resetTags();
    logger.setTags({ worker: 'etl', workflow: 'fotmob_stats', matchKey });

    const d1 = new D1Storage(this.env.DB);
    const r2 = new R2Storage(this.env.ETL_RAW_DATA);

    await step.do('track-start', async () => {
      await d1.trackWorkflowRun(event.instanceId, 'fotmob_stats', 'running', undefined, { matchKey });
    });

    try {
      const match = await step.do('get-match-info', async () => {
        return await d1.getMatch(matchKey) as any;
      }) as { home_team: string; away_team: string; utc_date: string; competition_code: string; home_score: number | null; away_score: number | null } | null;

      if (!match) {
        logger.info('Match not found');
        await step.do('track-not-found', async () => {
          await d1.trackWorkflowRun(event.instanceId, 'fotmob_stats', 'completed', undefined, { matchKey, reason: 'match_not_found' });
        });
        return;
      }

      // Check if we have a stored FotMob match ID
      const externalIds = await step.do('get-external-ids', async () => {
        return await d1.getExternalMatchIds(matchKey);
      });

      const rawStats = await step.do('extract-fotmob-stats', async () => {
        logger.info('Extracting stats via Browser Rendering');

        // Use browser-fetch service worker to bypass IP blocking
        const fetchProps: FetchPageProps = async <T>(path: string): Promise<T> => {
          const url = `https://www.fotmob.com${path}`;
          return browserFetchPageProps<T>(this.env.BROWSER_FETCH, url);
        };

        const extractor = new FotmobExtractor(fetchProps);
        const result = await extractor.extract(matchKey, {
          homeTeam: match.home_team,
          awayTeam: match.away_team,
          utcDate: match.utc_date,
          competitionCode: match.competition_code,
          homeScore: match.home_score ?? undefined,
          awayScore: match.away_score ?? undefined,
          fotmobMatchId: externalIds?.fotmobMatchId ?? undefined,
        });
        logger.info(`Extracted ${result.data.length} records`);
        return { data: result.data, raw: result.raw, source: result.source, extractedAt: result.extractedAt } as any;
      }) as { data: unknown[]; raw: unknown; source: string; extractedAt: string };

      if (rawStats.data.length === 0) {
        logger.info('No data found');
        await step.do('track-no-data', async () => {
          await d1.trackWorkflowRun(event.instanceId, 'fotmob_stats', 'completed', undefined, { matchKey, reason: 'no_data' });
        });
        return;
      }

      // Store FotMob match ID for future lookups
      await step.do('store-fotmob-match-id', async () => {
        const fotmobMatchId = (rawStats.data[0] as any)?.matchId;
        if (fotmobMatchId && !externalIds?.fotmobMatchId) {
          await d1.storeExternalMatchId(matchKey, 'fotmob', String(fotmobMatchId));
          logger.info(`Stored FotMob match ID: ${fotmobMatchId}`);
        }
      });

      await step.do('archive-raw-stats', async () => {
        const date = match.utc_date.split('T')[0];
        await r2.archiveStats('fotmob', date, matchKey, rawStats.raw);
      });

      // Transform + load stats.
      // Each step re-derives from rawStats to be self-contained (safe for workflow replay).
      const { statsCount, importId } = await step.do('load-stats', async () => {
        const stats = normalizeFotmobStats(matchKey, rawStats.raw);
        if (stats.length === 0) return { statsCount: 0, importId: 0 };
        const id = await d1.createImport('fotmob-stats-workflow');
        await d1.insertStats(stats, id);
        await d1.completeImport(id, `Fotmob stats loaded for ${matchKey}`);
        return { statsCount: stats.length, importId: id };
      });

      // Extract events from raw FotMob response + build statistics summary
      const { events, statistics } = await step.do('extract-events', async () => {
        const pageProps = rawStats.raw as any;
        const matchEvents = pageProps?.content?.matchFacts?.events?.events || [];
        const teams = pageProps?.header?.teams || [];
        const homeTeam = teams[0]?.name || match.home_team;
        const awayTeam = teams[1]?.name || match.away_team;

        const events: any[] = [];
        for (const ev of matchEvents) {
          const isHome = ev.isHome === true;
          const team = isHome ? homeTeam : awayTeam;
          const minute = ev.time?.toString()?.match(/(\d+)/)?.[1];
          if (!minute) continue;
          const min = Number.parseInt(minute, 10);
          const addedTime = ev.overloadTime ? Number.parseInt(ev.overloadTime, 10) : undefined;

          if (ev.type === 'Goal') {
            events.push({
              type: 'goal',
              minute: min,
              ...(addedTime && { extraMinute: addedTime }),
              team,
              player: ev.nameStr || ev.player?.name || 'Unknown',
              ...(ev.assistStr && { assist: ev.assistStr.replace(/^assist by /i, '') }),
              ...(ev.ownGoal && { detail: 'Own Goal' }),
              ...(ev.isPenalty && { detail: 'Penalty' }),
            });
          } else if (ev.type === 'Card') {
            events.push({
              type: 'card',
              minute: min,
              ...(addedTime && { extraMinute: addedTime }),
              team,
              player: ev.nameStr || ev.player?.name || 'Unknown',
              detail: ev.card === 'Yellow' ? 'Yellow Card'
                : ev.card === 'Red' ? 'Red Card'
                : ev.card === 'YellowRed' ? 'Second Yellow'
                : ev.card,
            });
          } else if (ev.type === 'Substitution') {
            events.push({
              type: 'subst',
              minute: min,
              ...(addedTime && { extraMinute: addedTime }),
              team,
              player: ev.swap?.[0]?.name || ev.nameStr || 'Unknown',
              detail: ev.swap?.[1]?.name,
            });
          }
        }

        events.sort((a, b) => a.minute - b.minute || (a.extraMinute ?? 0) - (b.extraMinute ?? 0));

        const stats = normalizeFotmobStats(matchKey, rawStats.raw);
        const statistics = buildStatisticsSummary(stats);

        logger.info(`Extracted ${events.length} events`);
        return { events, statistics };
      });

      // Update match with events and statistics
      await step.do('update-match-events', async () => {
        const matchId = await d1.getMatchId(matchKey);
        if (matchId && events.length > 0) {
          await d1.updateMatchStats(matchId, events, statistics, importId, 'fotmob');
          logger.info(`Updated match with ${events.length} events`);
        }
      });

      await step.do('track-complete', async () => {
        await d1.trackWorkflowRun(event.instanceId, 'fotmob_stats', 'completed', undefined, {
          matchKey,
          statsCount,
          importId,
        });
      });

      logger.info('Workflow completed', { statsCount });
    } catch (error) {
      await step.do('track-error', async () => {
        const errorMessage = error instanceof Error ? error.message : String(error);
        await d1.trackWorkflowRun(event.instanceId, 'fotmob_stats', 'failed', errorMessage, { matchKey });
      });
      throw error;
    }
  }
}
