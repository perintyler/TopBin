function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function handleOGTags(request: Request, url: URL, db: D1Database): Promise<Response | null> {
  const ua = request.headers.get('User-Agent') ?? '';
  if (!/Twitterbot|facebookexternalhit|Applebot|Slackbot|LinkedInBot|Discordbot|WhatsApp|TelegramBot/i.test(ua)) {
    return null;
  }

  const openGraphSlug = url.pathname.startsWith('/h/')
    ? url.pathname.slice(3)
    : url.pathname.match(/^\/highlights\/([^/]+)/)?.[1];

  if (!openGraphSlug) return null;

  const highlight = await db.prepare(
    'SELECT home_team, away_team, home_score, away_score, thumbnail_url, league, uuid FROM highlights WHERE uuid = ? OR match_slug = ?'
  ).bind(openGraphSlug, openGraphSlug).first<{
    home_team: string; away_team: string; home_score: number; away_score: number;
    thumbnail_url: string | null; league: string | null; uuid: string;
  }>();

  if (!highlight) return null;

  const isSharePath = /\/highlights\/[^/]+\/share\/?$/.test(url.pathname);
  const dest = isSharePath ? `${url.origin}/highlights/${highlight.uuid}/share` : `${url.origin}/highlights/${highlight.uuid}`;
  const hasScore = highlight.home_score != null && highlight.away_score != null;
  const matchup = `${highlight.home_team} vs ${highlight.away_team}`;
  const title = hasScore
    ? `${highlight.home_team} ${highlight.home_score}-${highlight.away_score} ${highlight.away_team}`
    : matchup;
  const description = highlight.league
    ? `${highlight.league} highlights on Topbin`
    : `${matchup} highlights on Topbin`;
  const imageUrl = `${url.origin}/api/og/${encodeURIComponent(highlight.uuid)}`;
  const imageAlt = hasScore ? `${title} highlight thumbnail` : `${matchup} highlight thumbnail`;

  return new Response(`<!DOCTYPE html><html><head>
<meta property="og:title" content="${escapeAttr(title)}">
<meta property="og:description" content="${escapeAttr(description)}">
<meta property="og:url" content="${escapeAttr(dest)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Topbin">
<meta property="og:image" content="${escapeAttr(imageUrl)}">
<meta property="og:image:secure_url" content="${escapeAttr(imageUrl)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${escapeAttr(imageAlt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeAttr(title)}">
<meta name="twitter:description" content="${escapeAttr(description)}">
<meta name="twitter:image" content="${escapeAttr(imageUrl)}">
<meta name="twitter:image:alt" content="${escapeAttr(imageAlt)}">
<title>${escapeAttr(title)}</title>
</head><body></body></html>`, {
    headers: { 'Content-Type': 'text/html;charset=UTF-8', 'Cache-Control': 'no-store' },
  });
}
