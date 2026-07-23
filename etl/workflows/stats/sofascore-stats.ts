// etl/workflows/stats/sofascore-stats.ts
// Sofascore stats workflow

import { WorkflowEntrypoint, WorkflowStep, WorkflowEvent } from 'cloudflare:workers';
import type { StatsWorkflowParams } from '../../types/workflow';
import { D1Storage } from '../../storage/d1';
import { R2Storage } from '../../storage/r2';
import { SofascoreExtractor } from '../../extractors/stats/sofascore';
import { browserFetchJson } from '../../browser/fetch';
import { normalizeSofascoreStats } from '../../transform/stats';
import type { Stat } from '../../types/stat';
import { logger } from '@topbin/observability';

interface Env {
  DB: D1Database;
  ETL_RAW_DATA: R2Bucket;
  BROWSER_FETCH: Fetcher;
  AXIOM_API_TOKEN?: string;
  ENVIRONMENT?: string;
}

const SOFASCORE_STAT_NAME_MAP: Record<string, string> = {
  'Ball possession': 'possession',
  'Total shots': 'totalShots',
  'Shots on target': 'shotsOnTarget',
  'Expected goals': 'expectedGoals',
  'Corner kicks': 'cornerKicks',
  'Fouls': 'fouls',
  'Offsides': 'offsides',
  'Passes': 'passes',
  'Passes %': 'passAccuracy',
  'Accurate passes %': 'passAccuracy',
  'Accurate passes': 'accuratePasses',
  'Goalkeeper saves': 'saves',
};

/** Build stat map from raw SofaScore data and normalize to Stat[] */
function buildNormalizedStats(matchKey: string, rawData: any[]): Stat[] {
  const rawRecord = rawData[0] as any;
  if (!rawRecord?.statistics) return [];

  const allPeriod = rawRecord.statistics.find((s: any) => s.period === 'ALL');
  if (!allPeriod) return [];

  const statMap: Record<string, { home: string | number; away: string | number }> = {};
  for (const group of allPeriod.groups || []) {
    for (const item of group.statisticsItems || []) {
      const key = SOFASCORE_STAT_NAME_MAP[item.name];
      if (key) {
        statMap[key] = { home: item.homeValue ?? item.home, away: item.awayValue ?? item.away };
      }
    }
  }

  return normalizeSofascoreStats(matchKey, statMap);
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

export class SofascoreStatsWorkflow extends WorkflowEntrypoint<Env, StatsWorkflowParams> {
  async run(event: WorkflowEvent<StatsWorkflowParams>, step: WorkflowStep) {
    const { matchKey } = event.payload;

    logger.configure(this.env);
    logger.resetTags();
    logger.setTags({ worker: 'etl', workflow: 'sofascore_stats', matchKey });

    const d1 = new D1Storage(this.env.DB);
    const r2 = new R2Storage(this.env.ETL_RAW_DATA);

    await step.do('track-start', async () => {
      await d1.trackWorkflowRun(event.instanceId, 'sofascore_stats', 'running', undefined, { matchKey });
    });

    try {
      // Look up match info from D1
      const match = await step.do('get-match-info', async () => {
        return await d1.getMatch(matchKey) as any;
      }) as { home_team: string; away_team: string; utc_date: string; competition_code: string; home_score: number | null; away_score: number | null } | null;

      if (!match) {
        logger.info('Match not found');
        await step.do('track-not-found', async () => {
          await d1.trackWorkflowRun(event.instanceId, 'sofascore_stats', 'completed', undefined, { matchKey, reason: 'match_not_found' });
        });
        return;
      }

      // Extract from Sofascore API (Browser Rendering has 10 concurrent sessions / 10 new per min)
      const rawStats = await step.do('extract-sofascore-stats', {
        retries: { limit: 4, delay: '15 seconds', backoff: 'exponential' },
      }, async () => {
        logger.info('Extracting stats');
        const extractor = new SofascoreExtractor(
          <T>(url: string) => browserFetchJson<T>(this.env.BROWSER_FETCH, url),
        );
        const result = await extractor.extract(matchKey, {
          homeTeam: match.home_team,
          awayTeam: match.away_team,
          utcDate: match.utc_date,
          competitionCode: match.competition_code,
          homeScore: match.home_score ?? undefined,
          awayScore: match.away_score ?? undefined,
        });
        logger.info(`Extracted ${result.data.length} records`);
        return { data: result.data, raw: result.raw, source: result.source, extractedAt: result.extractedAt } as any;
      }) as { data: unknown[]; raw: unknown; source: string; extractedAt: string };

      if (rawStats.data.length === 0) {
        logger.info('No data found');
        await step.do('track-no-data', async () => {
          await d1.trackWorkflowRun(event.instanceId, 'sofascore_stats', 'completed', undefined, { matchKey, reason: 'no_data' });
        });
        return;
      }

      // Archive raw data
      await step.do('archive-raw-stats', async () => {
        const date = match.utc_date.split('T')[0];
        await r2.archiveStats('sofascore', date, matchKey, rawStats.raw);
      });

      // Transform + load stats.
      // Each step re-derives from rawStats to be self-contained (safe for workflow replay).
      const { statsCount, importId } = await step.do('load-stats', async () => {
        const stats = buildNormalizedStats(matchKey, rawStats.data as any[]);
        if (stats.length === 0) return { statsCount: 0, importId: 0 };
        const id = await d1.createImport('sofascore-stats-workflow');
        await d1.insertStats(stats, id);
        await d1.completeImport(id, `Sofascore stats loaded for ${matchKey}`);
        return { statsCount: stats.length, importId: id };
      });

      // Extract events from raw SofaScore incidents + build statistics summary
      const { events, statistics } = await step.do('extract-events', async () => {
        const rawRecord = (rawStats.data as any[])[0];
        const incidents = rawRecord?.incidents || [];

        const events: any[] = [];
        for (const inc of incidents) {
          if (inc.incidentType === 'goal') {
            events.push({
              type: 'goal',
              minute: inc.time,
              ...(inc.addedTime && { extraMinute: inc.addedTime }),
              team: inc.isHome ? match.home_team : match.away_team,
              player: inc.player?.name || 'Unknown',
              ...(inc.assist1?.name && { assist: inc.assist1.name }),
              ...(inc.incidentClass === 'ownGoal' && { detail: 'Own Goal' }),
              ...(inc.incidentClass === 'penalty' && { detail: 'Penalty' }),
            });
          } else if (inc.incidentType === 'card') {
            const cardType = inc.incidentClass === 'yellow' ? 'Yellow Card'
              : inc.incidentClass === 'red' ? 'Red Card'
              : inc.incidentClass === 'yellowRed' ? 'Second Yellow'
              : inc.incidentClass;
            events.push({
              type: 'card',
              minute: inc.time,
              ...(inc.addedTime && { extraMinute: inc.addedTime }),
              team: inc.isHome ? match.home_team : match.away_team,
              player: inc.player?.name || 'Unknown',
              detail: cardType,
            });
          } else if (inc.incidentType === 'substitution') {
            events.push({
              type: 'subst',
              minute: inc.time,
              ...(inc.addedTime && { extraMinute: inc.addedTime }),
              team: inc.isHome ? match.home_team : match.away_team,
              player: inc.playerOut?.name || 'Unknown',
              detail: inc.playerIn?.name,
            });
          }
        }

        events.sort((a, b) => a.minute - b.minute || (a.extraMinute ?? 0) - (b.extraMinute ?? 0));

        const stats = buildNormalizedStats(matchKey, rawStats.data as any[]);
        const statistics = buildStatisticsSummary(stats);

        logger.info(`Extracted ${events.length} events from SofaScore incidents`);
        return { events, statistics };
      });

      // Update match with events and statistics
      await step.do('update-match-events', async () => {
        const matchId = await d1.getMatchId(matchKey);
        if (matchId && events.length > 0) {
          await d1.updateMatchStats(matchId, events, statistics, importId, 'sofascore');
          logger.info(`Updated match with ${events.length} events`);
        }
      });

      await step.do('track-complete', async () => {
        await d1.trackWorkflowRun(event.instanceId, 'sofascore_stats', 'completed', undefined, {
          matchKey,
          statsCount,
          importId,
        });
      });

      logger.info('Workflow completed', { statsCount });
    } catch (error) {
      await step.do('track-error', async () => {
        const errorMessage = error instanceof Error ? error.message : String(error);
        await d1.trackWorkflowRun(event.instanceId, 'sofascore_stats', 'failed', errorMessage, { matchKey });
      });
      throw error;
    }
  }
}
