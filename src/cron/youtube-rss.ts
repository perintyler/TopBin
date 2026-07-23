import { D1Storage } from '../../etl/storage/d1';
import { extractYouTubeSearchHighlights } from '@topbin/highlight-collector';
import { logger } from '@topbin/observability';
import { HIGHLIGHT_SOURCES } from '../../config/highlights';
import type { Env } from '../env';

export async function runYoutubeRSSCron(env: Env): Promise<void> {
  if (!HIGHLIGHT_SOURCES.youtube_search.enabled) {
    logger.info('youtube-search:disabled');
    return;
  }
  logger.info('youtube-search:start', { hour: new Date().getUTCHours() });

  if (!env.DB || !env.YOUTUBE_API_KEY) {
    logger.error('youtube-search:not_configured');
    return;
  }

  const d1 = new D1Storage(env.DB);

  try {
    const matches = await d1.getMatchesMissingYouTubeHighlights('youtube-shorts', 30);

    const importId = await d1.createImport('youtube-search-cron');

    const result = await extractYouTubeSearchHighlights(matches, env.YOUTUBE_API_KEY);

    let count = 0;
    if (result.highlights.length > 0) {
      const { inserted } = await d1.upsertHighlights(result.highlights, importId);
      count = inserted;
    }

    await d1.completeImport(importId, `YouTube Search: ${count} shorts`);
    logger.info('youtube-search:complete', { count });
  } catch (error) {
    logger.error('youtube-search:failed', error);
  }
}
