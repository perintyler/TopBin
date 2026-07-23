import type { StatsExtractor, ExtractorResult } from '../types';
import { LEAGUE_IDS } from '@topbin/fotmob';
import type { FotMobMatchDetails } from '@topbin/fotmob';
import { namesMatch } from '@topbin/matching';

export type FetchPageProps = <T>(path: string) => Promise<T>;

interface LeagueFixture {
  id: number;
  home: { name: string; score?: number };
  away: { name: string; score?: number };
  status: { finished: boolean; utcTime?: string; scoreStr?: string };
}

export class FotmobExtractor implements StatsExtractor {
  private fetchPageProps: FetchPageProps;

  constructor(fetchPageProps: FetchPageProps) {
    this.fetchPageProps = fetchPageProps;
  }

  /**
   * Extract match data using a known FotMob match ID
   */
  async extractByMatchId(fotmobMatchId: string | number): Promise<ExtractorResult<unknown>> {
    const details = await this.fetchPageProps<FotMobMatchDetails>(
      `/match/${fotmobMatchId}`,
    );

    return {
      data: [{ matchId: fotmobMatchId, ...details }],
      raw: details,
      source: 'fotmob',
      extractedAt: new Date().toISOString(),
    };
  }

  async extract(
    matchKey: string,
    match: { homeTeam: string; awayTeam: string; utcDate: string; competitionCode: string; homeScore?: number; awayScore?: number; fotmobMatchId?: string | number },
  ): Promise<ExtractorResult<unknown>> {
    // If we have a stored FotMob match ID, use direct lookup
    if (match.fotmobMatchId) {
      console.log(`[FotMob] Using stored match ID: ${match.fotmobMatchId}`);
      return this.extractByMatchId(match.fotmobMatchId);
    }
    const leagueId = LEAGUE_IDS[match.competitionCode];
    if (!leagueId) {
      return { data: [], raw: null, source: 'fotmob', extractedAt: new Date().toISOString() };
    }

    // Step 1: Get league fixtures to find the FotMob match ID
    const slug = match.competitionCode.toLowerCase();
    const leagueData = await this.fetchPageProps<{ fixtures?: { allMatches?: LeagueFixture[] } }>(
      `/leagues/${leagueId}/matches/${slug}`,
    );

    const allMatches = leagueData?.fixtures?.allMatches ?? [];

    // Find all name-matched fixtures, then prefer score-verified match
    const nameMatches = allMatches.filter(m => {
      if (!m.status?.finished) return false;
      return namesMatch(m.home.name, match.homeTeam) && namesMatch(m.away.name, match.awayTeam);
    });

    let fotmobMatch = nameMatches[0] ?? null;
    if (nameMatches.length > 1 && match.homeScore != null && match.awayScore != null) {
      const scoreMatch = nameMatches.find(m => {
        // Try home/away score fields first, then parse scoreStr ("2 - 1")
        if (m.home.score != null && m.away.score != null) {
          return m.home.score === match.homeScore && m.away.score === match.awayScore;
        }
        if (m.status.scoreStr) {
          const parts = m.status.scoreStr.split(/\s*-\s*/);
          return parts.length === 2 && parseInt(parts[0]) === match.homeScore && parseInt(parts[1]) === match.awayScore;
        }
        return false;
      });
      if (scoreMatch) fotmobMatch = scoreMatch;
    }

    if (!fotmobMatch) {
      const finished = allMatches.filter(m => m.status?.finished);
      const candidates = finished.map(m => `${m.home.name} vs ${m.away.name}`);
      console.log(`[FotMob] No match for "${match.homeTeam} vs ${match.awayTeam}" among ${candidates.length} finished: ${candidates.join(', ')}`);
      return { data: [], raw: null, source: 'fotmob', extractedAt: new Date().toISOString() };
    }

    // Step 2: Fetch match details
    const details = await this.fetchPageProps<FotMobMatchDetails>(
      `/match/${fotmobMatch.id}`,
    );

    return {
      data: [{ matchId: fotmobMatch.id, ...details }],
      raw: details,
      source: 'fotmob',
      extractedAt: new Date().toISOString(),
    };
  }
}
