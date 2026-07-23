import { getDb, withTransaction } from './core.js';
import { matchIdFromHighlight, matchIdFromMatch, canonicalMatchId, normalizeTeamName, resolveCompetitionCode } from '@topbin/matching';
import { queueHighlightUpsertById, queueMatchUpsertById } from './outbox.js';

export function backfillMatchKeys(): void {
  withTransaction(() => {
    // Step 0: Re-parse league from reddit titles for highlights stuck at "Unknown".
    // The reddit parser may have been improved since these were originally stored.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const unknownLeagueReddit = getDb().prepare(
      "SELECT id, title FROM highlights WHERE league = 'Unknown' AND title IS NOT NULL"
    ).all() as any[];

    if (unknownLeagueReddit.length > 0) {
      const updateLeague = getDb().prepare('UPDATE highlights SET league = ?, league_code = ? WHERE id = ?');
      let fixed = 0;
      for (const r of unknownLeagueReddit) {
        const title = r.title as string;
        const slashMatch = title.match(
          /\/\s*([A-Za-z][A-Za-z\s]+(?:League|Liga|Serie|Division|Cup|Lig|Pro|Championship|Eredivisie|Ekstraklasa|Bundesliga|MLS)[\w\s()]*)/
        );
        if (slashMatch) {
          const league = slashMatch[1]
            .replace(/\s*\d{2,4}\/\d{2,4}.*$/, '')
            .replace(/\s*\(.*?\)\s*/, ' ')
            .replace(/\s+\d+$/, '')
            .trim();
          const code = resolveCompetitionCode(league);
          if (code) {
            const id = r.id as string;
            updateLeague.run(league, code, id);
            queueHighlightUpsertById(id);
            fixed++;
            continue;
          }
        }
        const inlineLeagues: Array<[RegExp, string, string]> = [
          [/premier\s*league/i, 'Premier League', 'PL'],
          [/champions\s*league/i, 'Champions League', 'CL'],
          [/europa\s*league/i, 'Europa League', 'EL'],
          [/serie\s*a/i, 'Serie A', 'SA'],
          [/la\s*liga/i, 'La Liga', 'PD'],
          [/bundesliga/i, 'Bundesliga', 'BL1'],
          [/ligue\s*1/i, 'Ligue 1', 'FL1'],
          [/eredivisie/i, 'Eredivisie', 'DED'],
          [/super\s*lig/i, 'Süper Lig', 'TSL'],
          [/indian\s*super\s*league/i, 'Indian Super League', 'ISL'],
          [/betway\s*premiership/i, 'Betway Premiership', 'ZAP'],
        ];
        for (const [pattern, leagueName, code] of inlineLeagues) {
          if (pattern.test(title)) {
            const id = r.id as string;
            updateLeague.run(leagueName, code, id);
            queueHighlightUpsertById(id);
            fixed++;
            break;
          }
        }
      }
      if (fixed > 0)
        console.log(`[db] Re-parsed league from reddit titles for ${fixed} highlights`);
    }

    // Step 1: Regenerate match_key on ALL matches (to pick up alias changes)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const allMatches = getDb().prepare(
      'SELECT id, home_team, away_team, utc_date, competition_code, match_key FROM matches'
    ).all() as any[];
    {
      const stmt = getDb().prepare('UPDATE matches SET match_key = ? WHERE id = ?');
      let updated = 0;
      for (const r of allMatches) {
        const key = matchIdFromMatch({
          homeTeam: r.home_team,
          awayTeam: r.away_team,
          utcDate: r.utc_date,
          competitionCode: r.competition_code,
        });
        if (key !== r.match_key) {
          const id = r.id as string;
          stmt.run(key, id);
          queueMatchUpsertById(id);
          updated++;
        }
      }
      if (updated > 0)
        console.log(`[db] Refreshed match_key for ${updated} matches`);
    }

    // Step 2: Regenerate match_key for all highlights with known teams (picks up alias changes).
    // Also fix league_code when team-based inference overrides it.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const highlightsWithTeams = getDb().prepare(
      "SELECT id, home_team, away_team, match_date, published_at, league, league_code, match_key FROM highlights WHERE home_team <> 'Unknown' AND away_team <> 'Unknown'"
    ).all() as any[];
    {
      const updateKey = getDb().prepare('UPDATE highlights SET match_key = ? WHERE id = ?');
      const updateKeyAndCode = getDb().prepare('UPDATE highlights SET match_key = ?, league_code = ? WHERE id = ?');
      let updated = 0;
      for (const r of highlightsWithTeams) {
        const key = matchIdFromHighlight({
          homeTeam: r.home_team,
          awayTeam: r.away_team,
          matchDate: r.match_date,
          publishedAt: r.published_at,
          league: r.league,
          leagueCode: r.league_code,
        });
        if (key) {
          const newCode = key.split(':')[0];
          const keyChanged = key !== r.match_key;
          const codeChanged = newCode !== r.league_code;
          if (keyChanged || codeChanged) {
            const id = r.id as string;
            if (codeChanged) {
              updateKeyAndCode.run(key, newCode, id);
            } else {
              updateKey.run(key, id);
            }
            queueHighlightUpsertById(id);
            updated++;
          }
        }
      }
      if (updated > 0)
        console.log(`[db] Refreshed match_key for ${updated} highlights`);
    }

    // Step 3: For highlights with league "Unknown", fuzzy-match to a match by teams + date,
    // then backfill league, league_code, and match_key from the matched match
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const unknownLeague = getDb().prepare(
      "SELECT id, home_team, away_team, match_date, published_at FROM highlights WHERE match_key IS NULL AND home_team <> 'Unknown' AND away_team <> 'Unknown'"
    ).all() as any[];
    if (unknownLeague.length > 0) {
      const updateStmt = getDb().prepare('UPDATE highlights SET league = ?, league_code = ?, match_key = ? WHERE id = ?');
      let filled = 0;
      for (const r of unknownLeague) {
        const homeTeam = r.home_team as string;
        const awayTeam = r.away_team as string;
        const date = r.match_date || (r.published_at as string)?.split('T')[0];
        if (!date) continue;
        const nh = normalizeTeamName(homeTeam);
        const na = normalizeTeamName(awayTeam);
        const d = new Date(date + 'T12:00:00Z');
        const dayBefore = new Date(d.getTime() - 3 * 86400000).toISOString().split('T')[0];
        const dayAfter = new Date(d.getTime() + 86400000).toISOString().split('T')[0];

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let matchRow = getDb().prepare(`
          SELECT competition, competition_code, match_key FROM matches
          WHERE match_key IS NOT NULL
            AND match_key LIKE '%:' || ? || ':' || ? || ':%'
            AND utc_date >= ? AND utc_date <= ?
          LIMIT 1
        `).get(nh, na, `${dayBefore}T00:00:00`, `${dayAfter}T23:59:59`) as any;

        if (!matchRow) {
          matchRow = getDb().prepare(`
            SELECT competition, competition_code, match_key FROM matches
            WHERE (LOWER(home_team) LIKE ? OR ? LIKE '%' || LOWER(home_team) || '%')
              AND (LOWER(away_team) LIKE ? OR ? LIKE '%' || LOWER(away_team) || '%')
              AND utc_date >= ? AND utc_date <= ?
            LIMIT 1
          `).get(
            `%${homeTeam.toLowerCase()}%`, homeTeam.toLowerCase(),
            `%${awayTeam.toLowerCase()}%`, awayTeam.toLowerCase(),
            `${dayBefore}T00:00:00`, `${dayAfter}T23:59:59`
          ) as any;
        }

        if (matchRow) {
          const id = r.id as string;
          updateStmt.run(matchRow.competition, matchRow.competition_code, matchRow.match_key, id);
          queueHighlightUpsertById(id);
          filled++;
        }
      }
      if (filled > 0)
        console.log(`[db] Inferred league + match_key for ${filled} highlights via fuzzy match`);
    }

    // Step 4: For highlights STILL unmatched with valid team names, look up the home team
    // across ALL matches (any date) to find what competition they play in, then compute match_key.
    // This handles cases where the specific match hasn't been fetched yet but we know the team's league.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const stillUnmatched = getDb().prepare(
      "SELECT id, home_team, away_team, match_date, published_at FROM highlights WHERE match_key IS NULL AND home_team <> 'Unknown' AND away_team <> 'Unknown'"
    ).all() as any[];
    if (stillUnmatched.length > 0) {
      const updateStmt = getDb().prepare('UPDATE highlights SET league = ?, league_code = ?, match_key = ? WHERE id = ?');
      let filled = 0;
      for (const r of stillUnmatched) {
        const homeTeam = r.home_team as string;
        const awayTeam = r.away_team as string;
        const date = r.match_date || (r.published_at as string)?.split('T')[0];
        if (!date) continue;
        const nh = normalizeTeamName(homeTeam);
        if (nh.length < 4) continue;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let teamMatch = getDb().prepare(`
          SELECT competition, competition_code FROM matches
          WHERE match_key LIKE '%:' || ? || ':%'
          ORDER BY utc_date DESC LIMIT 1
        `).get(nh) as any;

        if (!teamMatch) {
          teamMatch = getDb().prepare(`
            SELECT competition, competition_code FROM matches
            WHERE LOWER(home_team) LIKE ? OR LOWER(away_team) LIKE ?
            ORDER BY utc_date DESC LIMIT 1
          `).get(`%${nh}%`, `%${nh}%`) as any;
        }

        if (!teamMatch) {
          const firstWord = nh.split(/\s+/)[0];
          if (firstWord.length >= 4 && firstWord !== nh) {
            teamMatch = getDb().prepare(`
              SELECT competition, competition_code FROM matches
              WHERE LOWER(home_team) LIKE ? OR LOWER(away_team) LIKE ?
              ORDER BY utc_date DESC LIMIT 1
            `).get(`%${firstWord}%`, `%${firstWord}%`) as any;
          }
        }

        if (teamMatch) {
          const id = r.id as string;
          const competitionCode = teamMatch.competition_code as string;
          const key = canonicalMatchId(homeTeam, awayTeam, date, competitionCode);
          updateStmt.run(teamMatch.competition, competitionCode, key, id);
          queueHighlightUpsertById(id);
          filled++;
        }
      }
      if (filled > 0)
        console.log(`[db] Inferred league + match_key for ${filled} highlights via team lookup`);
    }

    // Step 5: Fix orphaned match_keys — highlights that have a match_key but it doesn't join
    // to any match (e.g. published date != match date). Re-resolve using +/-5 day fuzzy match.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const orphaned = getDb().prepare(`
      SELECT h.id, h.home_team, h.away_team, h.match_date, h.published_at, h.match_key
      FROM highlights h
      LEFT JOIN matches m ON h.match_key = m.match_key
      WHERE h.match_key IS NOT NULL AND m.id IS NULL
        AND h.home_team <> 'Unknown' AND h.away_team <> 'Unknown'
    `).all() as any[];

    if (orphaned.length > 0) {
      const updateStmt = getDb().prepare('UPDATE highlights SET match_key = ? WHERE id = ?');
      let fixed = 0;
      for (const r of orphaned) {
        const homeTeam = r.home_team as string;
        const awayTeam = r.away_team as string;
        const date = r.match_date || (r.published_at as string)?.split('T')[0];
        if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        try {
          const nh = normalizeTeamName(homeTeam);
          const na = normalizeTeamName(awayTeam);
          if (nh.length < 3 || na.length < 3) continue;
          const d = new Date(date + 'T12:00:00Z');
          if (isNaN(d.getTime())) continue;
          const rangeBefore = new Date(d.getTime() - 5 * 86400000).toISOString().split('T')[0];
          const rangeAfter = new Date(d.getTime() + 86400000).toISOString().split('T')[0];

          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          let matchRow = getDb().prepare(`
            SELECT match_key FROM matches
            WHERE match_key IS NOT NULL
              AND match_key LIKE '%:' || ? || ':' || ? || ':%'
              AND utc_date >= ? AND utc_date <= ?
            LIMIT 1
          `).get(nh, na, `${rangeBefore}T00:00:00`, `${rangeAfter}T23:59:59`) as any;

          if (!matchRow) {
            matchRow = getDb().prepare(`
              SELECT match_key FROM matches
              WHERE match_key IS NOT NULL
                AND (LOWER(home_team) LIKE ? OR ? LIKE '%' || LOWER(home_team) || '%')
                AND (LOWER(away_team) LIKE ? OR ? LIKE '%' || LOWER(away_team) || '%')
                AND utc_date >= ? AND utc_date <= ?
              LIMIT 1
            `).get(
              `%${homeTeam.toLowerCase()}%`, homeTeam.toLowerCase(),
              `%${awayTeam.toLowerCase()}%`, awayTeam.toLowerCase(),
              `${rangeBefore}T00:00:00`, `${rangeAfter}T23:59:59`
            ) as any;
          }

          if (matchRow) {
            const id = r.id as string;
            updateStmt.run(matchRow.match_key, id);
            queueHighlightUpsertById(id);
            fixed++;
          }
        } catch { /* skip problematic entries */ }
      }
      if (fixed > 0)
        console.log(`[db] Fixed ${fixed} orphaned highlight match_keys via ±5 day fuzzy match`);
    }
  });
}
