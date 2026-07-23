// etl/workflows/stats/espn-stats.ts
// ESPN stats workflow

import { WorkflowEntrypoint, WorkflowStep, WorkflowEvent } from 'cloudflare:workers';
import type { StatsWorkflowParams } from '../../types/workflow';
import { D1Storage } from '../../storage/d1';
import { R2Storage } from '../../storage/r2';
import { EspnExtractor } from '../../extractors/stats/espn';
import { normalizeEspnStats } from '../../transform/stats';
import { logger } from '@topbin/observability';

interface Env {
  DB: D1Database;
  ETL_RAW_DATA: R2Bucket;
  AXIOM_API_TOKEN?: string;
  ENVIRONMENT?: string;
}

export class EspnStatsWorkflow extends WorkflowEntrypoint<Env, StatsWorkflowParams> {
  async run(event: WorkflowEvent<StatsWorkflowParams>, step: WorkflowStep) {
    const { matchKey } = event.payload;

    logger.configure(this.env);
    logger.resetTags();
    logger.setTags({ worker: 'etl', workflow: 'espn_stats', matchKey });

    const d1 = new D1Storage(this.env.DB);
    const r2 = new R2Storage(this.env.ETL_RAW_DATA);

    await step.do('track-start', async () => {
      await d1.trackWorkflowRun(event.instanceId, 'espn_stats', 'running', undefined, { matchKey });
    });

    try {
      const match = await step.do('get-match-info', async () => {
        return await d1.getMatch(matchKey) as any;
      }) as { home_team: string; away_team: string; utc_date: string; competition_code: string; home_score: number | null; away_score: number | null } | null;

      if (!match) {
        logger.info('Match not found');
        await step.do('track-not-found', async () => {
          await d1.trackWorkflowRun(event.instanceId, 'espn_stats', 'completed', undefined, { matchKey, reason: 'match_not_found' });
        });
        return;
      }

      const rawStats = await step.do('extract-espn-stats', async () => {
        logger.info('Extracting stats');
        const extractor = new EspnExtractor();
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
          await d1.trackWorkflowRun(event.instanceId, 'espn_stats', 'completed', undefined, { matchKey, reason: 'no_data' });
        });
        return;
      }

      await step.do('archive-raw-stats', async () => {
        const date = match.utc_date.split('T')[0];
        await r2.archiveStats('espn', date, matchKey, rawStats.raw);
      });

      const normalizedStats = await step.do('transform-stats', async () => {
        return normalizeEspnStats(matchKey, rawStats.raw, match.home_team);
      });

      const importId = await step.do('load-stats', async () => {
        if (normalizedStats.length === 0) return 0;
        const id = await d1.createImport('espn-stats-workflow');
        await d1.insertStats(normalizedStats, id);
        await d1.completeImport(id, `ESPN stats loaded for ${matchKey}`);
        return id;
      });

      await step.do('track-complete', async () => {
        await d1.trackWorkflowRun(event.instanceId, 'espn_stats', 'completed', undefined, {
          matchKey,
          statsCount: normalizedStats.length,
          importId,
        });
      });

      logger.info('Workflow completed', { statsCount: normalizedStats.length });
    } catch (error) {
      await step.do('track-error', async () => {
        const errorMessage = error instanceof Error ? error.message : String(error);
        await d1.trackWorkflowRun(event.instanceId, 'espn_stats', 'failed', errorMessage, { matchKey });
      });
      throw error;
    }
  }
}
