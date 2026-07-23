import type { StoryJob, MatchData, MatchStat } from './types';

export function buildContext(
  job: StoryJob,
  matchData: MatchData | null,
  matchStats: MatchStat[],
  newsArticles: Array<{ title: string; snippet?: string }>,
): string {
  const { homeTeam, awayTeam, homeScore, awayScore, league, matchDate, highlights } = job;

  let prompt = `Write a compelling match narrative for the following football game:\n\n`;
  prompt += `Match: ${homeTeam} ${homeScore !== undefined && awayScore !== undefined ? `${homeScore}-${awayScore}` : 'vs'} ${awayTeam}\n`;
  prompt += `Competition: ${league}\n`;
  if (matchDate) {
    prompt += `Date: ${new Date(matchDate).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}\n`;
  }
  prompt += `\n`;

  if (highlights.length > 0) {
    prompt += `Available Highlights (${highlights.length}):\n`;
    highlights.forEach((h, i) => {
      prompt += `  ${i + 1}. ${h.title} (${h.source})`;
      if (h.url) prompt += ` - ${h.url}`;
      prompt += `\n`;
    });
    prompt += `\n`;
  }

  if (matchData?.events) {
    try {
      const events = JSON.parse(matchData.events);
      if (events?.length > 0) {
        prompt += `Key Match Events:\n`;
        for (const event of events) {
          const time = event.minute ?? event.time?.elapsed ?? '?';
          const player = event.player?.name ?? event.player ?? 'Unknown';
          const team = event.team?.name ?? event.team ?? '';
          const type = event.type ?? event.event_type ?? '';
          prompt += `  ${time}' [${type}] ${player}`;
          if (team) prompt += ` (${team})`;
          if (event.detail) prompt += ` - ${event.detail}`;
          prompt += `\n`;
        }
        prompt += `\n`;
      }
    } catch { /* skip */ }
  }

  if (matchStats.length > 0) {
    const grouped = new Map<string, { home: unknown; away: unknown }>();
    for (const s of matchStats) {
      if (!grouped.has(s.stat_type)) grouped.set(s.stat_type, { home: null, away: null });
      const value = s.value_decimal ?? s.value_int ?? s.value_text;
      grouped.get(s.stat_type)![s.team as 'home' | 'away'] = value;
    }
    prompt += `Match Statistics:\n`;
    for (const [type, vals] of grouped) {
      const label = type.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      prompt += `  ${label}: ${job.homeTeam} ${vals.home ?? '?'} - ${job.awayTeam} ${vals.away ?? '?'}\n`;
    }
    prompt += `\n`;
  }

  if (newsArticles.length > 0) {
    prompt += `Additional Context from News:\n`;
    for (const article of newsArticles.slice(0, 5)) {
      prompt += `  - ${article.title}\n`;
      if (article.snippet) prompt += `    ${article.snippet}\n`;
    }
    prompt += `\n`;
  }

  prompt += `Generate an engaging narrative that tells the story of this match. Focus on the overall match narrative, incorporating key events, player performances, and tactical insights. Write in a journalistic style similar to The Athletic or The Guardian. Be approximately 200-300 words.`;

  return prompt;
}

export async function searchNews(
  query: string,
  serperApiKey: string,
): Promise<Array<{ title: string; snippet?: string }>> {
  const response = await fetch('https://google.serper.dev/news', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-KEY': serperApiKey,
    },
    body: JSON.stringify({ q: query, num: 5, tbs: 'qdr:w' }),
  });

  if (!response.ok) throw new Error(`Serper API error: ${response.status}`);
  const result = await response.json() as any;
  return result.news || [];
}
