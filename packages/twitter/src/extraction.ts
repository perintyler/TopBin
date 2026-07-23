/**
 * Tweet extraction — extracts match info from tweet context clues.
 *
 * Uses multiple signals (in priority order):
 * 1. Classic text patterns (score lines, "vs" patterns)
 * 2. Hashtag CamelCase match patterns (#ParmaCagliari → Parma vs Cagliari)
 * 3. @mention handles → team name mapping
 * 4. Known team names in plain text
 * 5. Account → league inference (e.g. @premierleague → Premier League)
 * 6. Hashtag → league mapping (#UCL → Champions League)
 * 7. LLM fallback for ambiguous tweets (batch call)
 */

import type { TweetContext, TweetMatchResult } from './types';
import { HANDLE_TO_TEAM, SKIP_HANDLES, ACCOUNT_LEAGUE, HASHTAG_LEAGUE } from './data/handles';
import { KNOWN_TEAMS } from './data/known-teams';

function resolveHandleToTeam(handle: string): string | null {
  const lower = handle.toLowerCase();
  if (SKIP_HANDLES.has(lower)) return null;
  return HANDLE_TO_TEAM[lower] || null;
}

function leagueFromHashtags(hashtags: string[]): string | null {
  for (const tag of hashtags) {
    const league = HASHTAG_LEAGUE[tag.toLowerCase()];
    if (league) return league;
  }
  return null;
}

function leagueFromAccount(account: string): string | null {
  return ACCOUNT_LEAGUE[account.toLowerCase()] || null;
}

function leagueFromText(text: string): string | null {
  const patterns: [RegExp, string][] = [
    [/\bPremier League\b/i, 'Premier League'],
    [/\bChampions League\b/i, 'Champions League'],
    [/\bEuropa League\b/i, 'Europa League'],
    [/\bConference League\b/i, 'Conference League'],
    [/\bLa Liga\b/i, 'La Liga'],
    [/\bBundesliga\b/i, 'Bundesliga'],
    [/\bSerie A\b/i, 'Serie A'],
    [/\bLigue 1\b/i, 'Ligue 1'],
    [/\bMLS\b/, 'MLS'],
    [/\bEredivisie\b/i, 'Eredivisie'],
    [/\bCopa Libertadores\b/i, 'Copa Libertadores'],
  ];
  for (const [re, league] of patterns) {
    if (re.test(text)) return league;
  }
  return null;
}

/**
 * Split a CamelCase hashtag into two team names.
 * e.g. "ParmaCagliari" → ["Parma", "Cagliari"]
 * Only returns a match if at least one part looks like a known team.
 */
function splitCamelCaseHashtag(tag: string): [string, string] | null {
  const m = tag.match(/^([A-Z][a-zÀ-ÿ]+)([A-Z][a-zÀ-ÿ]+)$/);
  if (!m) return null;
  const [, a, b] = m;
  const aIsTeam = KNOWN_TEAMS.some(t => t.pattern.test(a));
  const bIsTeam = KNOWN_TEAMS.some(t => t.pattern.test(b));
  if (!aIsTeam && !bIsTeam) return null;
  return [a, b];
}

/**
 * Extract teams from @mentions by mapping handles to team names.
 */
function teamsFromMentions(mentions: string[]): string[] {
  const teams: string[] = [];
  const seen = new Set<string>();
  for (const handle of mentions) {
    const team = resolveHandleToTeam(handle);
    if (team && !seen.has(team)) {
      seen.add(team);
      teams.push(team);
    }
  }
  return teams;
}

/**
 * Scan tweet text for known team names. Returns teams in order of appearance.
 */
function teamsFromText(text: string): string[] {
  const teams: string[] = [];
  const seen = new Set<string>();
  // Strip URLs to avoid false positives; replace @mentions with just the handle
  // text (e.g. "@Brighton" → "Brighton") so team names in handles are still matchable
  const clean = text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/@(\w+)/g, '$1');
  for (const { pattern, name } of KNOWN_TEAMS) {
    const m = clean.match(pattern);
    if (m) {
      let resolved = name;
      if (name.includes('$1') && m[1]) {
        let suffix = m[1];
        if (suffix.toLowerCase() === 'utd') suffix = 'United';
        resolved = name.replace('$1', suffix);
      }
      if (!seen.has(resolved)) {
        seen.add(resolved);
        teams.push(resolved);
      }
    }
  }
  return teams;
}

/**
 * Look for "against X" or "visits X" patterns in text to find an opponent.
 */
function opponentFromContext(text: string): string | null {
  const againstMatch = text.match(
    /\bagainst\s+([A-Z][A-Za-zÀ-ÿ\s]+?)(?:\s+(?:tomorrow|today|tonight|yesterday|this|at|in|on|\d)|\.|,|$)/i,
  );
  if (againstMatch) {
    const candidate = againstMatch[1].trim();
    for (const { pattern, name } of KNOWN_TEAMS) {
      if (pattern.test(candidate)) return name;
    }
  }
  return null;
}

/**
 * Main extraction function — deterministic, no network calls.
 */
export function extractMatchFromTweet(ctx: TweetContext): TweetMatchResult {
  const { text, hashtags, mentions, account } = ctx;
  let home = 'Unknown';
  let away = 'Unknown';
  let homeScore: number | undefined;
  let awayScore: number | undefined;

  // Step 1: Classic text patterns — "Team A 2-1 Team B"
  const scoreMatch = text.match(
    /([A-Z][A-Za-zÀ-ÿ\s.'&]+?)\s*\[?(\d+)\]?\s*[-–]\s*\[?(\d+)\]?\s*([A-Z][A-Za-zÀ-ÿ\s.'&]+?)(?:\s*[|·\n]|$)/m,
  );
  if (scoreMatch) {
    home = scoreMatch[1].trim().slice(0, 50);
    away = scoreMatch[4].trim().slice(0, 50);
    homeScore = parseInt(scoreMatch[2]);
    awayScore = parseInt(scoreMatch[3]);
  }

  // "Team A vs Team B"
  if (home === 'Unknown') {
    const vsMatch = text.match(
      /([A-Z][A-Za-zÀ-ÿ\s.'&]+?)\s+(?:vs?\.?|versus)\s+([A-Z][A-Za-zÀ-ÿ\s.'&]+?)(?:\s*[|·\n!(?:,#]|\s+(?:with|in|at|on|for|the|is|was|has|had|and)\b|$)/mi,
    );
    if (vsMatch) {
      home = vsMatch[1].trim().slice(0, 50);
      away = vsMatch[2].trim().slice(0, 50);
      const parenScore = text.match(/\((\d+)\s*[-–]\s*(\d+)\)/);
      if (parenScore) {
        homeScore = parseInt(parenScore[1]);
        awayScore = parseInt(parenScore[2]);
      }
    }
  }

  // Step 2: Hashtag CamelCase — "#ParmaCagliari"
  if (home === 'Unknown') {
    for (const tag of hashtags) {
      const teams = splitCamelCaseHashtag(tag);
      if (teams) {
        home = teams[0];
        away = teams[1];
        const hashScoreRe = new RegExp(`#${tag}\\s+(\\d+)\\s*[-–]\\s*(\\d+)`);
        const hashScore = text.match(hashScoreRe);
        if (hashScore) {
          homeScore = parseInt(hashScore[1]);
          awayScore = parseInt(hashScore[2]);
        }
        break;
      }
    }
  }

  // Step 3: @mention-based team extraction
  if (home === 'Unknown') {
    const mentionTeams = teamsFromMentions(mentions);
    if (mentionTeams.length >= 2) {
      home = mentionTeams[0];
      away = mentionTeams[1];
    } else if (mentionTeams.length === 1) {
      home = mentionTeams[0];
      const opponent = opponentFromContext(text);
      if (opponent && opponent !== home) {
        away = opponent;
      }
    }
  }

  // Step 4: Team names in text
  if (home === 'Unknown') {
    const textTeams = teamsFromText(text);
    if (textTeams.length >= 2) {
      home = textTeams[0];
      away = textTeams[1];
    } else if (textTeams.length === 1) {
      home = textTeams[0];
    }
  }

  // Step 4.5: Source account team inference — if posted by a club account, we know one team
  if (home === 'Unknown' && ctx.sourceAccountTeam) {
    home = ctx.sourceAccountTeam;
  }

  // If we have home but no away, try text scanning and context
  if (home !== 'Unknown' && away === 'Unknown') {
    const textTeams = teamsFromText(text);
    const opponent = textTeams.find(t => t !== home);
    if (opponent) {
      away = opponent;
    } else {
      const ctxOpponent = opponentFromContext(text);
      if (ctxOpponent && ctxOpponent !== home) {
        away = ctxOpponent;
      }
    }
  }

  // If away is still unknown but source account team is set and home is a different team,
  // the club posted about their opponent's goal — source account is the other team
  if (away === 'Unknown' && ctx.sourceAccountTeam && home !== 'Unknown' && home !== ctx.sourceAccountTeam) {
    away = ctx.sourceAccountTeam;
  }

  // Step 5: League resolution
  const league = leagueFromText(text)
    || leagueFromHashtags(hashtags)
    || leagueFromAccount(account)
    || 'Unknown';

  return { home, away, homeScore, awayScore, league };
}

