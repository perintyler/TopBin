// @topbin/footystats — Footystats H2H match page parser

export interface FootystatsMatchEvent {
  type: 'goal';
  minute: number;
  extraMinute?: number;
  team: string;
  player: string;
  assist?: string;
  detail?: string;
}

export interface FootystatsMatchStats {
  possession?: { home: string; away: string };
  shotsTotal?: { home: number; away: number };
  shotsOnGoal?: { home: number; away: number };
  xG?: { home: number; away: number };
  corners?: { home: number; away: number };
  fouls?: { home: number; away: number };
  offsides?: { home: number; away: number };
}

export interface FootystatsParseResult {
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
  events: FootystatsMatchEvent[];
  statistics: FootystatsMatchStats;
}

/**
 * Parse a footystats H2H match page (markdown format) into structured match data.
 *
 * Expected content structure:
 *   {homeTeam} vs {awayTeam}...
 *   Final Results
 *   {homeScore} - {awayScore}
 *   HT (x - y)
 *   [Goal scorer links with minutes]
 *   | Data | Home | Away |
 *   | Possession | 47% | 53% |
 *   | Shots | 15 | 17 |
 *   ...
 */
export function parseFootystatsMatch(content: string): FootystatsParseResult | null {
  const finalIdx = content.indexOf('Final Results');
  if (finalIdx === -1) return null;

  // Extract teams from the page header: "{Home} vs {Away}...Stats, H2H"
  const teams = extractTeams(content);
  if (!teams) return null;

  // Work with the section after "Final Results"
  const section = content.slice(finalIdx);

  // Extract score: first "X - Y" pattern after Final Results
  const scoreMatch = section.match(/(\d+)\s*-\s*(\d+)/);
  if (!scoreMatch) return null;

  const homeScore = parseInt(scoreMatch[1]);
  const awayScore = parseInt(scoreMatch[2]);

  // Extract events (goalscorers with minutes)
  const events = extractEvents(section, teams.home, teams.away, homeScore, awayScore);

  // Extract stats table
  const statistics = extractStats(section);

  return {
    homeTeam: teams.home,
    awayTeam: teams.away,
    homeScore,
    awayScore,
    events,
    statistics,
  };
}

function extractTeams(content: string): { home: string; away: string } | null {
  // Pattern: "{Home} FC vs {Away} FCStats, H2H" in the page title
  const titleMatch = content.match(
    /([A-Z][\w\s.&'-]+?)\s+vs\s+([A-Z][\w\s.&'-]+?)(?:Stats|H2H|$)/m,
  );
  if (titleMatch) {
    return {
      home: titleMatch[1].replace(/\s*FC\s*$/, '').trim(),
      away: titleMatch[2].replace(/\s*FC\s*$/, '').trim(),
    };
  }

  // Fallback: look in the stats table header
  // | Data | [Home](/clubs/...) | [Away](/clubs/...) |
  const tableMatch = content.match(/\|\s*Data\s*\|\s*\[([^\]]+)\]/);
  if (tableMatch) {
    const awayMatch = content.match(/\|\s*Data\s*\|[^|]+\|\s*\[([^\]]+)\]/);
    if (awayMatch) {
      return { home: tableMatch[1].trim(), away: awayMatch[1].trim() };
    }
  }

  return null;
}

function extractEvents(
  section: string,
  homeTeam: string,
  awayTeam: string,
  _homeScore: number,
  _awayScore: number,
): FootystatsMatchEvent[] {
  const events: FootystatsMatchEvent[] = [];

  // Goal section sits between the HT score and the stats table.
  // Layout (from real scraped markdown):
  //
  //   Home goal pattern:  [Scorer] -> No Assist/[Assist] -> minute'
  //   Away goal pattern:  minute' -> [Assist]? [Scorer] -> detail?
  //
  // Key insight: if minute comes AFTER a player line -> home goal
  //              if minute comes BEFORE a player line -> away goal

  const tableIdx = section.indexOf('| Data |');
  if (tableIdx === -1) return events;

  const goalSection = section.slice(0, tableIdx);
  const lines = goalSection.split('\n').map(l => l.trim()).filter(Boolean);

  // Find where goals start (skip "Final Results", score, HT lines)
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].match(/^\(.*\)$/)) {
      // HT score line like "(0 - 0)"
      start = i + 1;
      break;
    }
  }

  // Track which lines have been consumed by a goal entry
  const consumed = new Set<number>();
  let i = start;

  while (i < lines.length) {
    const minuteMatch = lines[i].match(/^(\d+)(?:\+(\d+))?'$/);
    if (minuteMatch) {
      const minute = parseInt(minuteMatch[1]);
      const extraMinute = minuteMatch[2] ? parseInt(minuteMatch[2]) : undefined;

      // Look back for unconsumed player lines (home goal pattern)
      let homeScorer: string | undefined;
      let homeAssist: string | undefined;
      const homeConsumed: number[] = [];

      for (let back = 1; back <= 3 && i - back >= start; back++) {
        const idx = i - back;
        if (consumed.has(idx)) break;
        const backLine = lines[idx];
        if (backLine.match(/^\d+(\+\d+)?'$/)) break;
        const player = extractPlayer(backLine);
        if (player && !homeScorer) {
          homeScorer = player;
          homeConsumed.push(idx);
        } else if (player && homeScorer) {
          homeAssist = homeScorer;
          homeScorer = player;
          homeConsumed.push(idx);
          break;
        } else if (backLine === 'No Assist') {
          homeConsumed.push(idx);
          continue;
        }
      }

      // Look forward for player lines (away goal pattern)
      const nextHasPlayer = i + 1 < lines.length && extractPlayer(lines[i + 1]) !== null;

      if (homeScorer && !nextHasPlayer) {
        // HOME GOAL
        events.push({
          type: 'goal',
          minute,
          ...(extraMinute !== undefined && { extraMinute }),
          team: homeTeam,
          player: homeScorer,
          ...(homeAssist && { assist: homeAssist }),
        });
        consumed.add(i);
        for (const idx of homeConsumed) consumed.add(idx);
        i++;
      } else if (nextHasPlayer) {
        // AWAY GOAL: minute' -> [Assist]? [Scorer] -> detail?
        const playerLine = lines[i + 1];
        const players = [...playerLine.matchAll(/\[([^\]]+)\]\(\/players\//g)];
        let scorer: string | undefined;
        let assist: string | undefined;

        if (players.length >= 2) {
          assist = players[0][1];
          scorer = players[1][1];
        } else if (players.length === 1) {
          scorer = players[0][1];
        }

        let detail: string | undefined;
        let detailIdx = -1;
        if (i + 2 < lines.length) {
          const detailLine = lines[i + 2];
          if (detailLine === 'Penalty' || detailLine === 'Own Goal') {
            detail = detailLine;
            detailIdx = i + 2;
          }
        }

        if (scorer) {
          events.push({
            type: 'goal',
            minute,
            ...(extraMinute !== undefined && { extraMinute }),
            team: awayTeam,
            player: scorer,
            ...(assist && { assist }),
            ...(detail && { detail }),
          });
        }

        consumed.add(i);
        consumed.add(i + 1);
        if (detailIdx >= 0) consumed.add(detailIdx);
        i += detailIdx >= 0 ? 3 : 2;
      } else {
        i++;
      }
    } else {
      i++;
    }
  }

  events.sort((a, b) => a.minute - b.minute || (a.extraMinute ?? 0) - (b.extraMinute ?? 0));
  return events;
}

function extractPlayer(line: string): string | null {
  // Match markdown link: [Player Name](/players/...)
  const match = line.match(/\[([^\]]+)\]\(\/players\//);
  if (match) return match[1];
  return null;
}

function extractStats(section: string): FootystatsMatchStats {
  const stats: FootystatsMatchStats = {};

  // Parse markdown table rows: | Label | homeVal | awayVal |
  const rows = section.match(/\|\s*(\w[\w\s]*?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/g);
  if (!rows) return stats;

  for (const row of rows) {
    const cols = row.split('|').map(c => c.trim()).filter(Boolean);
    if (cols.length < 3) continue;
    const [label, homeVal, awayVal] = cols;

    switch (label) {
      case 'Possession':
        stats.possession = { home: homeVal, away: awayVal };
        break;
      case 'Shots':
        stats.shotsTotal = { home: parseInt(homeVal) || 0, away: parseInt(awayVal) || 0 };
        break;
      case 'Shots On Target':
        stats.shotsOnGoal = { home: parseInt(homeVal) || 0, away: parseInt(awayVal) || 0 };
        break;
      case 'xG':
        stats.xG = { home: parseFloat(homeVal) || 0, away: parseFloat(awayVal) || 0 };
        break;
      case 'Corners':
        stats.corners = { home: parseInt(homeVal) || 0, away: parseInt(awayVal) || 0 };
        break;
      case 'Fouls':
        stats.fouls = { home: parseInt(homeVal) || 0, away: parseInt(awayVal) || 0 };
        break;
      case 'Offsides':
        stats.offsides = { home: parseInt(homeVal) || 0, away: parseInt(awayVal) || 0 };
        break;
      case 'Cards':
        // Cards are in the stats table but not in FootystatsMatchStats type as a pair
        break;
    }
  }

  return stats;
}
