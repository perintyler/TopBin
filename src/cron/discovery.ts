import { logger } from '@topbin/observability';
import type { Env } from '../env';

export async function runDiscoveryCron(env: Env): Promise<void> {
  logger.info('discovery:start');

  if (!env.DISCOVERY_WORKFLOW) {
    logger.error('discovery:not_configured');
    return;
  }

  const date = new Date().toISOString().split('T')[0];
  const workflowId = `discovery-${date}-${Date.now()}`;

  try {
    const instance = await env.DISCOVERY_WORKFLOW.create({
      id: workflowId,
      params: { date },
    });
    logger.info('discovery:triggered', { workflowId: instance.id });
  } catch (error) {
    logger.error('discovery:failed', error);
  }
}
