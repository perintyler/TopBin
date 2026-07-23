import { Hono } from 'hono';
import type { Env } from '../env';
import { toCamel, attachMatch, fetchMatchStatsBatch } from '@topbin/highlight-queue';
import { getOrSet } from '../lib/cache';

const stories = new Hono<{ Bindings: Env; Variables: { authedUserId: number | null } }>();

// GET / — returns highlights that have match stories
stories.get('/', async (c) => {
  const authedUserId = c.get('authedUserId');
  if (!authedUserId || !c.env.DB) return c.json({ error: 'Unauthorized' }, 401);

  const query = `
    SELECT
      h.*,
      s.narrative as story_narrative,
      s.key_moments as story_key_moments,
      s.player_highlights as story_player_highlights,
      m.events,
      m.competition,
      m.competition_code,
      m.matchday,
      m.status as match_status,
      COALESCE(ui.watched, 0) as watched,
      COALESCE(ui.liked, 0) as liked,
      COALESCE(ui.disliked, 0) as disliked
    FROM highlights h
    INNER JOIN matches m ON h.match_key = m.match_key
    INNER JOIN stories s ON m.match_key = s.match_key
    LEFT JOIN user_interactions ui ON ui.highlight_id = h.id AND ui.user_id = ?
    WHERE h.video_url IS NOT NULL
      AND (h.video_embed IS NOT NULL OR h.video_url LIKE '%.mp4%' OR h.video_url LIKE '%.webm%' OR h.video_url LIKE '%v.redd.it%' OR h.video_url LIKE '%youtube.com%')
    ORDER BY h.published_at DESC
    LIMIT 50
  `;

  const fetchStories = async () => {
    const { results } = await c.env.DB!.prepare(query).bind(authedUserId).all();
    const matchKeys = [...new Set(results.map((r: any) => r.match_key).filter(Boolean))] as string[];
    const statsMap = await fetchMatchStatsBatch(c.env.DB!, matchKeys);
    const highlights = results.map((row: any) => {
      const h = toCamel(row);
      attachMatch(h, h.matchKey ? statsMap.get(h.matchKey as string) || null : null);
      if (h.storyNarrative) {
        h.story = {
          narrative: h.storyNarrative,
          keyMoments: h.storyKeyMoments ? JSON.parse(h.storyKeyMoments as string) : [],
          playerHighlights: h.storyPlayerHighlights ? JSON.parse(h.storyPlayerHighlights as string) : []
        };
        delete h.storyNarrative;
        delete h.storyKeyMoments;
        delete h.storyPlayerHighlights;
      }
      return h;
    });
    return { highlights };
  };

  if (c.env.CACHE) {
    const { data, hit } = await getOrSet(c.env.CACHE, `stories:${authedUserId}`, 300, fetchStories, c.executionCtx);
    c.header('x-cache', hit ? 'HIT' : 'MISS');
    return c.json(data);
  }

  return c.json(await fetchStories());
});

export default stories;
