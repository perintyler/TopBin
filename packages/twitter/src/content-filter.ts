/**
 * Content filter — identifies tweets likely to be football match highlights
 * vs player montages, fan polls, promotional content, etc.
 *
 * Key principle: legitimate highlights reference a specific match event in a
 * specific game (goal scored, result, match hashtag). Noise tweets are about
 * individual players without match context, promos, or nostalgia content.
 */

export function isHighlightTweet(text: string, hasVideo: boolean, account: string): boolean {
  const cleanText = text
    .split('\n')
    .filter(l => l.trim() !== account && !l.trim().startsWith('@'))
    .join('\n');
  const lower = cleanText.toLowerCase();

  // ── Reject patterns ──

  // Montages, compilations, historical content, lineup posts, fan polls
  if (/\b(every|all\s+\d+|top\s+\d+|best\s+\d+|worst\s+\d+)\b/i.test(lower) &&
      /\b(goal|save|assist|moment|season|career|time)\b/i.test(lower)) return false;
  if (/\b(never forget|remember when|on this day|years ago|throwback)\b/i.test(lower)) return false;
  if (/\b(predict|vote|poll|which club|who will|fans\s+(predict|react|rank))\b/i.test(lower)) return false;
  if (/\b(line[- ]?up|squad|starting\s+xi|bench|team\s+news)\b/i.test(lower)) return false;
  if (/\bRT @/i.test(text)) return false;

  // Sponsorship / promo content (camera selfie emoji + @mention = sponsored content)
  if (/🤳\s*@/.test(cleanText)) return false;
  if (/@snapdragon/i.test(lower)) return false;

  // International callup / transfer news (not match highlights)
  if (/\b(call[- ]?up|called[- ]?up|is back with|joins|signs for|transfer)\b/i.test(lower)) return false;

  // Player-only praise without match context (short tweets about individuals)
  if (/\b(what a player|what a career)\b/i.test(lower)) return false;
  if (/=\s*passion/i.test(lower)) return false;
  if (/\b(celebrations?\s+here|we count)\b/i.test(lower)) return false;

  // ── Accept patterns (ordered by specificity) ──

  // Score pattern between team-like words (strongest signal)
  const scorePattern = /[A-Za-zÀ-ÿ]\s+\[?\d+\]?\s*[-–]\s*\[?\d+\]?\s+[A-Za-zÀ-ÿ]/;
  const dateScorePattern = /\d+\s*[-–]\s*\d+\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/i;
  const hasMatchScore = scorePattern.test(cleanText) && !dateScorePattern.test(cleanText);

  const hasFootballContext =
    /\b(goal|highlight|hat[- ]?trick|penalt|free[- ]?kick|volley|screamer|stunner|equaliser|equalizer|winner|opener|brace)\b/i.test(lower);
  const hasScoreContext =
    /\b(FT|HT|full[- ]?time|half[- ]?time|result|final score)\b/i.test(lower);

  // Match hashtag patterns (e.g., #ParmaCagliari, #MUNARS)
  const hasMatchHashtag = /#[A-Z][a-z]+[A-Z][a-z]+/.test(text);

  // Match-specific phrasing (goal in context of a specific game)
  const hasMatchEventContext =
    /\b(of the night|pulls one back|doubles? the|winning goal|at the .+!|opens? the scoring|first of the|gives .+ (the|their)|strikes? (in|at|to))\b/i.test(lower);

  const hasAnyScore = /\d+\s*[-–]\s*\d+/.test(cleanText);

  if (hasMatchScore) return true;
  if (hasAnyScore && (hasFootballContext || hasScoreContext)) return true;
  if (hasMatchHashtag) return true;

  // VS/v pattern (e.g., "Team A vs Team B", "Team A v Team B")
  if (/[A-Za-zÀ-ÿ]\s+(?:vs?\.?|versus)\s+[A-Za-zÀ-ÿ]/i.test(cleanText)) return true;

  // Video + football context ONLY if there's also match context (hashtag, score, event phrasing)
  if (hasVideo && hasFootballContext && (hasMatchHashtag || hasAnyScore || hasMatchEventContext)) return true;

  // Video + ball emoji ONLY with match context
  if (hasVideo && cleanText.includes('⚽') && (hasMatchHashtag || hasAnyScore)) return true;

  // Club accounts posting video — they only post about their own team, so any video
  // that passes the reject filters above is worth ingesting as a potential highlight.
  // The reject patterns already exclude lineups, polls, montages, transfers, and promos.
  const AGGREGATOR_ACCOUNTS = new Set(['premierleague', 'laligaen', 'bundesliga_en', 'seriea_en', 'ligue1_eng',
    'championsleague', 'europaleague', 'brfootball', 'mls', 'espnfc', '433', 'goal',
    'onefootball', 'skyfootball', 'uefacom',
    'tycsports', 'ligaafa', 'espnargentina', 'tntsportsar',
    'brasileirao', 'espnbrasil', 'officialpsl', 'supersporttv']);
  if (hasVideo && !AGGREGATOR_ACCOUNTS.has(account.toLowerCase())) return true;

  return false;
}
