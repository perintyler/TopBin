// @topbin/fbref — FBref HTML match report parser

export interface FbrefMatchEvent {
  type: 'goal' | 'card' | 'subst';
  minute: number;
  extraMinute?: number;
  team: string;
  player: string;
  assist?: string;
  detail?: string;
}

export interface FbrefMatchStats {
  possession?: { home: string; away: string };
  shotsOnGoal?: { home: number; away: number };
  shotsTotal?: { home: number; away: number };
  xG?: { home: number; away: number };
  corners?: { home: number; away: number };
  fouls?: { home: number; away: number };
  saves?: { home: number; away: number };
  offsides?: { home: number; away: number };
  passes?: { home: number; away: number };
  passAccuracy?: { home: string; away: string };
}

export interface FbrefParseResult {
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
  events: FbrefMatchEvent[];
  statistics: FbrefMatchStats;
}

/**
 * Parse an FBref match report HTML page into structured match data.
 *
 * FBref uses well-structured HTML tables with `data-stat` attributes,
 * but some stat tables are hidden inside HTML comments that need to be stripped.
 */
export function parseFbrefMatchReport(html: string): FbrefParseResult | null {
  const cleaned = html.replace(/<!--/g, '').replace(/-->/g, '');

  const teams = extractTeams(cleaned);
  if (!teams) return null;

  const score = extractScore(cleaned);
  if (!score) return null;

  const events = extractEvents(cleaned, teams.home, teams.away);
  const statistics = extractStats(cleaned);

  return {
    homeTeam: teams.home,
    awayTeam: teams.away,
    homeScore: score.home,
    awayScore: score.away,
    events,
    statistics,
  };
}

function extractTeams(html: string): { home: string; away: string } | null {
  const scoreboxMatch = html.match(/class="scorebox"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/);
  if (!scoreboxMatch) return null;

  const scorebox = scoreboxMatch[0];
  const teamMatches = [...scorebox.matchAll(/<strong>\s*<a[^>]*href="\/en\/squads\/[^"]*"[^>]*>([^<]+)<\/a>\s*<\/strong>/g)];
  if (teamMatches.length < 2) return null;

  return {
    home: teamMatches[0][1].trim(),
    away: teamMatches[1][1].trim(),
  };
}

function extractScore(html: string): { home: number; away: number } | null {
  const scoreMatches = [...html.matchAll(/<div\s+class="score"[^>]*>\s*(\d+)\s*<\/div>/g)];
  if (scoreMatches.length < 2) return null;

  return {
    home: parseInt(scoreMatches[0][1]),
    away: parseInt(scoreMatches[1][1]),
  };
}

function extractEvents(html: string, homeTeam: string, awayTeam: string): FbrefMatchEvent[] {
  const events: FbrefMatchEvent[] = [];

  const scoreboxMatch = html.match(/class="scorebox"([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>/);
  if (!scoreboxMatch) return events;
  const scorebox = scoreboxMatch[1];

  const scoreIdx = scorebox.indexOf('class="score"');
  if (scoreIdx === -1) return events;

  const secondScoreIdx = scorebox.indexOf('class="score"', scoreIdx + 1);

  const homeSection = scorebox.slice(0, scoreIdx);
  const awaySection = secondScoreIdx > 0 ? scorebox.slice(secondScoreIdx) : '';

  parseEventsFromSection(homeSection, homeTeam, events);
  parseEventsFromSection(awaySection, awayTeam, events);

  events.sort((a, b) => a.minute - b.minute || (a.extraMinute ?? 0) - (b.extraMinute ?? 0));
  return events;
}

function parseEventsFromSection(section: string, team: string, events: FbrefMatchEvent[]): void {
  let match;

  // Goal patterns
  const goalPattern = /(?:<a[^>]*>([^<]+)<\/a>[^]*?)?class="event_icon\s+goal"[^]*?(\d+)(?:\+(\d+))?[&rsquo;'′]/g;
  while ((match = goalPattern.exec(section)) !== null) {
    events.push({
      type: 'goal',
      minute: parseInt(match[2]),
      ...(match[3] && { extraMinute: parseInt(match[3]) }),
      team,
      player: match[1]?.trim() || 'Unknown',
    });
  }

  const goalPattern2 = /(\d+)(?:\+(\d+))?[&rsquo;'′][^]*?<a[^>]*>([^<]+)<\/a>[^]*?class="event_icon\s+goal"/g;
  while ((match = goalPattern2.exec(section)) !== null) {
    const isDup = events.some(e => e.minute === parseInt(match![1]) && e.team === team);
    if (!isDup) {
      events.push({
        type: 'goal',
        minute: parseInt(match[1]),
        ...(match[2] && { extraMinute: parseInt(match[2]) }),
        team,
        player: match[3]?.trim() || 'Unknown',
      });
    }
  }

  const generalGoalPattern = /<a[^>]*href="\/en\/players\/[^"]*"[^>]*>([^<]+)<\/a>[\s\S]{0,200}?(?:own_goal|goal)[\s\S]{0,100}?(\d+)(?:\+(\d+))?[&rsquo;'′\u2019]/g;
  while ((match = generalGoalPattern.exec(section)) !== null) {
    const player = match[1]?.trim();
    const minute = parseInt(match[2]);
    const isDup = events.some(e => e.minute === minute && e.team === team && e.player === player);
    if (!isDup && player) {
      const isOwnGoal = /own_goal/.test(match[0]);
      events.push({
        type: 'goal',
        minute,
        ...(match[3] && { extraMinute: parseInt(match[3]) }),
        team,
        player,
        ...(isOwnGoal && { detail: 'Own Goal' }),
      });
    }
  }

  const generalGoalPattern2 = /(\d+)(?:\+(\d+))?[&rsquo;'′\u2019][\s\S]{0,200}?(?:own_goal|goal)[\s\S]{0,100}?<a[^>]*href="\/en\/players\/[^"]*"[^>]*>([^<]+)<\/a>/g;
  while ((match = generalGoalPattern2.exec(section)) !== null) {
    const minute = parseInt(match[1]);
    const player = match[3]?.trim();
    const isDup = events.some(e => e.minute === minute && e.team === team);
    if (!isDup && player) {
      const isOwnGoal = /own_goal/.test(match[0]);
      events.push({
        type: 'goal',
        minute,
        ...(match[2] && { extraMinute: parseInt(match[2]) }),
        team,
        player,
        ...(isOwnGoal && { detail: 'Own Goal' }),
      });
    }
  }

  // Card patterns
  const cardPattern = /<a[^>]*href="\/en\/players\/[^"]*"[^>]*>([^<]+)<\/a>[\s\S]{0,200}?(yellow_card|yellow_red_card|red_card)[\s\S]{0,100}?(\d+)(?:\+(\d+))?[&rsquo;'′\u2019]/g;
  while ((match = cardPattern.exec(section)) !== null) {
    const player = match[1]?.trim();
    const cardType = match[2];
    if (player) {
      events.push({
        type: 'card',
        minute: parseInt(match[3]),
        ...(match[4] && { extraMinute: parseInt(match[4]) }),
        team,
        player,
        detail: cardType === 'red_card' ? 'Red Card' : cardType === 'yellow_red_card' ? 'Second Yellow' : 'Yellow Card',
      });
    }
  }

  const cardPattern2 = /(\d+)(?:\+(\d+))?[&rsquo;'′\u2019][\s\S]{0,200}?(yellow_card|yellow_red_card|red_card)[\s\S]{0,100}?<a[^>]*href="\/en\/players\/[^"]*"[^>]*>([^<]+)<\/a>/g;
  while ((match = cardPattern2.exec(section)) !== null) {
    const minute = parseInt(match[1]);
    const player = match[4]?.trim();
    const cardType = match[3];
    const isDup = events.some(e => e.minute === minute && e.team === team && e.type === 'card');
    if (!isDup && player) {
      events.push({
        type: 'card',
        minute,
        ...(match[2] && { extraMinute: parseInt(match[2]) }),
        team,
        player,
        detail: cardType === 'red_card' ? 'Red Card' : cardType === 'yellow_red_card' ? 'Second Yellow' : 'Yellow Card',
      });
    }
  }
}

function extractStats(html: string): FbrefMatchStats {
  const stats: FbrefMatchStats = {};

  const possMatch = html.match(/Possession[\s\S]*?(\d+)%[\s\S]*?(\d+)%/);
  if (possMatch) {
    stats.possession = { home: `${possMatch[1]}%`, away: `${possMatch[2]}%` };
  }

  const teamStatsMatch = html.match(/<table[^>]*id="team_stats"[^>]*>([\s\S]*?)<\/table>/);
  if (teamStatsMatch) {
    parseStatsTable(teamStatsMatch[1], stats);
  }

  const extraMatch = html.match(/<table[^>]*id="team_stats_extra"[^>]*>([\s\S]*?)<\/table>/);
  if (extraMatch) {
    parseStatsExtraTable(extraMatch[1], stats);
  }

  return stats;
}

function parseStatsTable(table: string, stats: FbrefMatchStats): void {
  const rows = [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)];

  for (const row of rows) {
    const content = row[1];

    const thMatch = content.match(/<th[^>]*>([\s\S]*?)<\/th>/);
    if (!thMatch) continue;
    const label = thMatch[1].replace(/<[^>]+>/g, '').trim();

    const tdMatches = [...content.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)];
    if (tdMatches.length < 2) continue;

    const homeVal = tdMatches[0][1].replace(/<[^>]+>/g, '').trim();
    const awayVal = tdMatches[1][1].replace(/<[^>]+>/g, '').trim();

    switch (true) {
      case /possession/i.test(label):
        stats.possession = { home: homeVal.replace(/[^0-9%]/g, ''), away: awayVal.replace(/[^0-9%]/g, '') };
        break;
      case /shots on target/i.test(label):
        stats.shotsOnGoal = { home: parseNum(homeVal), away: parseNum(awayVal) };
        break;
      case /^shots$/i.test(label):
        stats.shotsTotal = { home: parseNum(homeVal), away: parseNum(awayVal) };
        break;
      case /saves/i.test(label):
        stats.saves = { home: parseNum(homeVal), away: parseNum(awayVal) };
        break;
      case /fouls/i.test(label):
        stats.fouls = { home: parseNum(homeVal), away: parseNum(awayVal) };
        break;
      case /corner/i.test(label):
        stats.corners = { home: parseNum(homeVal), away: parseNum(awayVal) };
        break;
      case /offside/i.test(label):
        stats.offsides = { home: parseNum(homeVal), away: parseNum(awayVal) };
        break;
    }
  }
}

function parseStatsExtraTable(table: string, stats: FbrefMatchStats): void {
  const rows = [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)];

  for (const row of rows) {
    const content = row[1];
    const tdMatches = [...content.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)];

    const thMatch = content.match(/<th[^>]*>([\s\S]*?)<\/th>/);
    if (!thMatch || tdMatches.length < 2) continue;

    const label = thMatch[1].replace(/<[^>]+>/g, '').trim();
    const homeVal = tdMatches[0][1].replace(/<[^>]+>/g, '').trim();
    const awayVal = tdMatches[1][1].replace(/<[^>]+>/g, '').trim();

    if (/xg/i.test(label)) {
      stats.xG = { home: parseFloat(homeVal) || 0, away: parseFloat(awayVal) || 0 };
    } else if (/pass.*completion/i.test(label) || /cmp%/i.test(label)) {
      stats.passAccuracy = { home: homeVal, away: awayVal };
    } else if (/passes.*completed/i.test(label) || /^passes$/i.test(label) || /att/i.test(label)) {
      const homeNum = parseNum(homeVal);
      const awayNum = parseNum(awayVal);
      if (homeNum > 0 || awayNum > 0) {
        stats.passes = { home: homeNum, away: awayNum };
      }
    }
  }
}

function parseNum(val: string): number {
  const m = val.match(/(\d+)/);
  return m ? parseInt(m[1]) : 0;
}

// Re-export scraper
export {
  scrapeFbrefForMissingMatches,
  type FbrefRepository,
  type FbrefScraperOptions,
} from './scraper.js';
