import { logger } from '@topbin/observability';
import type { Env } from '../env';

export async function runHighlightsCollectorCron(env: Env): Promise<void> {
  logger.info('highlights-collector:start');

  if (!env.HIGHLIGHTS_COLLECTOR_WORKFLOW) {
    logger.error('highlights-collector:not_configured');
    return;
  }

  const workflowId = `highlights-collector-${Date.now()}`;

  try {
    const instance = await env.HIGHLIGHTS_COLLECTOR_WORKFLOW.create({
      id: workflowId,
      params: { daysBack: 3 },
    });
    logger.info('highlights-collector:triggered', { workflowId: instance.id });
  } catch (error) {
    logger.error('highlights-collector:failed', error);
  }
}
