// Personalization stays in this browser. Send only bounded topic weights for the next page.
export function topics(h) {
  return [...new Set([
    h.homeTeam && 'club:' + h.homeTeam, h.awayTeam && 'club:' + h.awayTeam,
    h.featuredPlayer && 'player:' + h.featuredPlayer, h.leagueCode && 'league:' + h.leagueCode,
    h.playType && 'type:' + h.playType,
  ].filter(Boolean))];
}

export function learn(weights, h, { seconds, completion, rewatches, vote }) {
  if (!vote && !seconds) return weights; // a failed start is not a dislike
  const reward = vote || (rewatches ? 2 : completion >= .8 ? 1.3 : seconds < 2 ? -1 : completion >= .45 ? .4 : 0);
  const next = new Map();
  for (const [key, value] of weights) if (Math.abs(value) > .1) next.set(key, value * .96);
  for (const key of topics(h)) {
    const scale = key.startsWith('club:') ? .5 : key.startsWith('league:') ? .25 : 1;
    next.set(key, Math.min(4, Math.max(-4, (next.get(key) || 0) + scale * reward)));
  }
  return new Map([...next].sort((a,b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0,32));
}
