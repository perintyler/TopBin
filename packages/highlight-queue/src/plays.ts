type Row = Record<string, unknown>;

const words = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export function describePlay(row: Row) {
  const caption = String(row.title ?? '').replace(/https?:\/\/\S+/g, '');
  const tokens = new Set(words(caption));
  let playType = /\b(?:save[sd]?|stop|denies|keeper|goalkeeper|defesa)\b|🧤|تصدي/i.test(caption) ? 'Save'
    : /\b(?:block|tackle|clearance|interception)\b/i.test(caption) ? 'Defending'
    : /\b(?:dribble|skills?|footwork|nutmeg|control|backheel)\b/i.test(caption) ? 'Skill'
    : /\b(?:assist|pass|switch|build.up)\b|➡/i.test(caption) ? 'Assist'
    : /\b(?:go+a+l+s?|golos?|scores?|scoring|strikes?|netted|header|volley|finish(?:es)?|equaliser|winner|brace|screamer)\b|هدف/i.test(caption) ? 'Goal' : 'Play';
  let player = '', eventKey = '';
  try {
    const events = JSON.parse(String(row.events ?? '[]'));
    const goals = Array.isArray(events) ? events.filter(e => e?.type?.toLowerCase?.() === 'goal' && typeof e.player === 'string') : [];
    const named = goals.filter(g => {
      const name = words(g.player);
      return name.length && (name.every(w => tokens.has(w)) ||
        (name.at(-1)!.length >= 4 && tokens.has(name.at(-1)!)));
    });
    if (['Goal', 'Play'].includes(playType) && named.length === 1 && !/brace|hat.trick|two goals/i.test(caption)) {
      player = named[0].player;
      if (playType === 'Goal' && named[0].minute != null) eventKey = [row.match_key, player, named[0].minute].join('|');
    }
  } catch { /* Incomplete match data should not block playback. */ }
  // A vague caption alone is never enough to merge two different plays.
  const media = String(row.video_url).match(/twimg\.com\/(?:amplify_video|ext_tw_video)\/(\d+)\//)?.[1];
  return { playType, player, eventKey: eventKey || media || row.video_url };
}

export function rankPlays(rows: Row[], signals: Map<string, number>) {
  const affinity = (key: string) => Math.max(-5, Math.min(5, signals.get(key) || 0));
  const ranked = rows.map(row => {
    const { playType, player, eventKey } = describePlay(row);
    const age = Math.max(0, (Date.now() - Date.parse(String(row.match_date))) / 86400000) || 0;
    const duration = Number(row.duration_seconds);
    const taste = affinity('type:' + playType) + affinity('league:' + row.league_code)
      + affinity('club:' + row.home_team) + affinity('club:' + row.away_team)
      + (player ? affinity('player:' + player) * 1.4 : 0);
    const score = 13 / (1 + age / 4) + Math.min(7, Math.max(-7, taste))
      + (duration >= 10 && duration <= 38 ? 1.5 : 0)
      + (playType === 'Play' ? 0 : 1.3) + (player ? 1 : 0)
      + (/\d+x(?:1920|1350|1280|852)\//.test(String(row.video_url)) ? 1 : 0)
      + Math.random() * 3 - Math.min(8, Number(row.watch_count || 0) * 2);
    row.play_type = playType;
    if (player) row.featured_player = player;
    delete row.watch_count;
    return { row, score, eventKey };
  }).sort((a,b) => b.score - a.score);
  const unique = new Map<unknown, Row>();
  for (const { row, eventKey } of ranked) {
    const main = unique.get(eventKey);
    if (main) ((main.alternate_ids ??= []) as unknown[]).push(row.id);
    else unique.set(eventKey, row);
  }
  return Array.from(unique.values());
}
