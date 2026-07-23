import type { MatchData } from './types';

export function extractKeyMoments(matchData: MatchData | null): string[] | null {
  if (!matchData?.events) return null;
  try {
    const events = JSON.parse(matchData.events);
    const moments: string[] = [];
    for (const e of events) {
      const time = e.minute ?? e.time?.elapsed ?? '?';
      const player = e.player?.name ?? e.player ?? 'Unknown';
      const team = e.team?.name ?? e.team ?? '';
      const type = e.type ?? e.event_type ?? '';
      if (type === 'Goal' || type === 'goal') {
        moments.push(`${time}' – ${player} scores for ${team}`);
      } else if (type === 'Card' && (e.detail?.includes('Red') || e.detail?.includes('red'))) {
        moments.push(`${time}' – ${player} sent off (${team})`);
      }
    }
    return moments.length > 0 ? moments : null;
  } catch {
    return null;
  }
}

export function extractPlayerHighlights(matchData: MatchData | null): Array<{ player: string; moment: string }> | null {
  if (!matchData?.events) return null;
  try {
    const events = JSON.parse(matchData.events);
    const players = new Map<string, number>();
    for (const e of events) {
      if ((e.type === 'Goal' || e.type === 'goal') && e.player?.name) {
        players.set(e.player.name, (players.get(e.player.name) || 0) + 1);
      }
    }
    const highlights: Array<{ player: string; moment: string }> = [];
    for (const [player, count] of players) {
      highlights.push({ player, moment: count === 1 ? 'Goal' : `${count} goals` });
    }
    return highlights.length > 0 ? highlights : null;
  } catch {
    return null;
  }
}
