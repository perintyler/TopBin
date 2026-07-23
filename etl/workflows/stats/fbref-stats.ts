// etl/workflows/stats/fbref-stats.ts
// FBref stats workflow
//
// Note: FBref requires HTML scraping which is complex to do from a Worker.
// This workflow is scaffolded but the extractor is not yet implemented.
// FBref data can be loaded manually or via a separate process.

import { WorkflowEntrypoint, WorkflowStep, WorkflowEvent } from 'cloudflare:workers';
import type { StatsWorkflowParams } from '../../types/workflow';
import { D1Storage } from '../../storage/d1';
import { logger } from '@topbin/observability';

interface Env {
  DB: D1Database;
  ETL_RAW_DATA: R2Bucket;
  AXIOM_API_TOKEN?: string;
  ENVIRONMENT?: string;
}

export class FBrefStatsWorkflow extends WorkflowEntrypoint<Env, StatsWorkflowParams> {
  async run(event: WorkflowEvent<StatsWorkflowParams>, step: WorkflowStep) {
    const { matchKey } = event.payload;

    logger.configure(this.env);
    logger.resetTags();
    logger.setTags({ worker: 'etl', workflow: 'fbref_stats', matchKey });

    const d1 = new D1Storage(this.env.DB);

    await step.do('track-start', async () => {
      await d1.trackWorkflowRun(event.instanceId, 'fbref_stats', 'running', undefined, { matchKey });
    });

    try {
      // FBref requires HTML scraping which needs a browser or complex parsing.
      // For now, skip extraction and mark as completed with no data.
      // The Sofascore, ESPN, and FotMob workflows cover the same stats.
      logger.info('Skipping extraction (HTML scraping not yet implemented in Worker)');

      await step.do('track-complete', async () => {
        await d1.trackWorkflowRun(event.instanceId, 'fbref_stats', 'completed', undefined, {
          matchKey,
          reason: 'extractor_not_implemented',
          statsCount: 0,
        });
      });
    } catch (error) {
      await step.do('track-error', async () => {
        const errorMessage = error instanceof Error ? error.message : String(error);
        await d1.trackWorkflowRun(event.instanceId, 'fbref_stats', 'failed', errorMessage, { matchKey });
      });
      throw error;
    }
  }
}
