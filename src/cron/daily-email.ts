import { logger } from '@topbin/observability';
import type { Env } from '../env';

export async function runDailyEmailCron(env: Env): Promise<void> {
  logger.info('daily-stats:start');
  if (!env.DB || !env.RESEND_API_KEY) {
    logger.error('daily-stats:not_configured');
    return;
  }
  try {
    await sendDailyStatsEmail(env);
    logger.info('daily-stats:sent');
  } catch (error) {
    logger.error('daily-stats:failed', error);
  }
}

async function sendDailyStatsEmail(env: Env): Promise<void> {
  const db = env.DB!;

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const totalHighlights = await db.prepare('SELECT COUNT(*) as c FROM highlights').first<{ c: number }>();

  // Single query to aggregate all user stats (replaces 4N individual queries)
  const userStats = await db.prepare(`
    SELECT
      u.id, u.email, u.name,
      COALESCE(SUM(ui.watched), 0) as watched_all,
      COALESCE(SUM(CASE WHEN ui.watched = 1 AND ui.watched_at >= datetime('now', '-7 days') THEN 1 ELSE 0 END), 0) as watched_week,
      COALESCE(SUM(ui.liked), 0) as liked,
      COALESCE(SUM(ui.disliked), 0) as disliked
    FROM users u
    LEFT JOIN user_interactions ui ON ui.user_id = u.id
    GROUP BY u.id
    ORDER BY u.created_at
  `).all<{ id: string; email: string; name: string; watched_all: number; watched_week: number; liked: number; disliked: number }>();

  let rows = '';
  for (const u of userStats.results) {
    rows += `
      <tr>
        <td style="padding:8px 12px;border-bottom:1px solid #eee"><strong>${u.name || u.email.split('@')[0]}</strong><br><span style="color:#888;font-size:13px">${u.email}</span></td>
        <td style="padding:8px 12px;border-bottom:1px solid #eee;text-align:center">${u.watched_all}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #eee;text-align:center">${u.watched_week}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #eee;text-align:center">${u.liked}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #eee;text-align:center">${u.disliked}</td>
      </tr>`;
  }

  // Recent likes in the last 24h
  const recentLikes = await db.prepare(`
    SELECT u.name, u.email, h.title, h.home_team, h.away_team, h.home_score, h.away_score, h.league, ui.liked_at
    FROM user_interactions ui
    JOIN users u ON u.id = ui.user_id
    JOIN highlights h ON h.id = ui.highlight_id
    WHERE ui.liked = 1 AND ui.liked_at > ?
    ORDER BY ui.liked_at DESC
  `).bind(since).all();

  // Recent dislikes in the last 24h
  const recentDislikes = await db.prepare(`
    SELECT u.name, u.email, h.title, h.home_team, h.away_team, h.home_score, h.away_score, h.league, ui.disliked_at
    FROM user_interactions ui
    JOIN users u ON u.id = ui.user_id
    JOIN highlights h ON h.id = ui.highlight_id
    WHERE ui.disliked = 1 AND ui.disliked_at > ?
    ORDER BY ui.disliked_at DESC
  `).bind(since).all();

  let likesList = '';
  if (recentLikes.results.length > 0) {
    likesList = `
      <h3 style="margin-top:24px;margin-bottom:8px">Liked in the last 24h</h3>
      <ul style="list-style:none;padding:0;margin:0">
        ${recentLikes.results.map((r: any) => {
          const who = r.name || r.email.split('@')[0];
          const match = `${r.home_team} ${r.home_score ?? ''} - ${r.away_score ?? ''} ${r.away_team}`;
          return `<li style="padding:6px 0;border-bottom:1px solid #f0f0f0"><span style="color:#e25555">&#9829;</span> <strong>${who}</strong> &mdash; ${match} <span style="color:#888;font-size:13px">(${r.league || ''})</span></li>`;
        }).join('')}
      </ul>`;
  }

  let dislikesList = '';
  if (recentDislikes.results.length > 0) {
    dislikesList = `
      <h3 style="margin-top:24px;margin-bottom:8px">Disliked in the last 24h</h3>
      <ul style="list-style:none;padding:0;margin:0">
        ${recentDislikes.results.map((r: any) => {
          const who = r.name || r.email.split('@')[0];
          const match = `${r.home_team} ${r.home_score ?? ''} - ${r.away_score ?? ''} ${r.away_team}`;
          return `<li style="padding:6px 0;border-bottom:1px solid #f0f0f0"><span style="color:#888">&#128078;</span> <strong>${who}</strong> &mdash; ${match} <span style="color:#888;font-size:13px">(${r.league || ''})</span></li>`;
        }).join('')}
      </ul>`;
  }

  const date = new Date().toLocaleDateString('en-US', { timeZone: 'America/Chicago', weekday: 'long', month: 'short', day: 'numeric' });

  const html = `
    <div style="font-family:-apple-system,system-ui,sans-serif;max-width:600px;margin:0 auto">
      <h2 style="margin-bottom:4px">TopBin Daily Stats</h2>
      <p style="color:#888;margin-top:0">${date}</p>
      <p><strong>${userStats.results.length}</strong> users &middot; <strong>${totalHighlights?.c ?? 0}</strong> highlights</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        <thead>
          <tr style="background:#f5f5f5">
            <th style="padding:8px 12px;text-align:left">User</th>
            <th style="padding:8px 12px;text-align:center">Watched</th>
            <th style="padding:8px 12px;text-align:center">This Week</th>
            <th style="padding:8px 12px;text-align:center">Liked</th>
            <th style="padding:8px 12px;text-align:center">Disliked</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      ${likesList}
      ${dislikesList}
    </div>`;

  await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
    },
    body: JSON.stringify({
      from: 'TopBin <platypus@barry.rocks>',
      to: [env.DAILY_EMAIL_RECIPIENT!],
      subject: `TopBin Stats — ${date}`,
      html,
    }),
  });
}
