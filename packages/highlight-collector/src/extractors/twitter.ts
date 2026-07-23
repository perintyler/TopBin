// Twitter/X highlight extractor — uses GraphQL API via @topbin/twitter

import type { Match, Highlight, ExtractorResult, HighlightExtractor } from '../types';
import { fetchTwitterApiHighlights, setAnthropicApiKey, setTwitterBearerToken } from '@topbin/twitter';
import { logger } from '@topbin/observability';
import type { TwitterConfig } from '@topbin/twitter';
import { matchIdFromHighlight, namesMatch, resolveCompetitionCode } from '@topbin/matching';
import { TWITTER_CONFIG } from './twitter-accounts';

export class TwitterExtractor implements HighlightExtractor {
  private config: TwitterConfig;

  constructor(config?: TwitterConfig, anthropicApiKey?: string, twitterBearerToken?: string) {
    this.config = config ?? TWITTER_CONFIG;
    if (anthropicApiKey) setAnthropicApiKey(anthropicApiKey);
    if (twitterBearerToken) setTwitterBearerToken(twitterBearerToken);
  }

  async extract(matches: Match[]): Promise<ExtractorResult<Highlight>> {
    try {
      const twitterHighlights = await Promise.race([
        fetchTwitterApiHighlights(this.config, {
          from: new Date(Date.now() - 24 * 60 * 60 * 1000),
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Twitter extraction timed out after 300s')), 300_000)
        ),
      ]);

      // Resolve partial highlights against known fixtures
      let resolved = 0;
      for (const th of twitterHighlights) {
        const hasHome = th.homeTeam !== 'Unknown';
        const hasAway = th.awayTeam !== 'Unknown';
        if (hasHome && hasAway) continue;

        const highlightDate = th.publishedAt.split('T')[0];
        const leagueCode = resolveCompetitionCode(th.league);

        // Allow ±1 day for late-night matches
        const prevDate = new Date(new Date(highlightDate).getTime() - 86400000).toISOString().split('T')[0];
        const nextDate = new Date(new Date(highlightDate).getTime() + 86400000).toISOString().split('T')[0];
        const validDates = new Set([prevDate, highlightDate, nextDate]);

        if (hasHome || hasAway) {
          // One team known — find fixture by team + date + league
          const knownTeam = hasHome ? th.homeTeam : th.awayTeam;
          const candidates = matches.filter(m => {
            const matchDate = m.utc_date.split('T')[0];
            if (!validDates.has(matchDate)) return false;
            if (leagueCode && m.competition_code !== leagueCode) return false;
            return namesMatch(m.home_team, knownTeam) || namesMatch(m.away_team, knownTeam);
          });

          if (candidates.length !== 1) continue;

          const fixture = candidates[0];
          const knownIsHome = namesMatch(fixture.home_team, knownTeam);
          th.homeTeam = fixture.home_team;
          th.awayTeam = fixture.away_team;
          if (!knownIsHome && hasHome && th.homeScore !== undefined) {
            const tmpScore = th.homeScore;
            th.homeScore = th.awayScore;
            th.awayScore = tmpScore;
          }
          if (th.league === 'Unknown') th.league = fixture.competition;
          resolved++;
        } else if (leagueCode) {
          // Both teams unknown but league is known — find the single fixture for that league + date
          const candidates = matches.filter(m => {
            const matchDate = m.utc_date.split('T')[0];
            if (!validDates.has(matchDate)) return false;
            return m.competition_code === leagueCode;
          });

          // Only resolve if there's exactly one match in that league on that date
          if (candidates.length !== 1) continue;

          const fixture = candidates[0];
          th.homeTeam = fixture.home_team;
          th.awayTeam = fixture.away_team;
          if (th.league === 'Unknown') th.league = fixture.competition;
          resolved++;
        }
      }
      if (resolved > 0) {
        logger.info(`[TwitterExtractor] Fixture resolution filled ${resolved} partial highlights`);
      }

      const highlights: Highlight[] = twitterHighlights.map((th) => {
        const matchKey = matchIdFromHighlight({
          homeTeam: th.homeTeam,
          awayTeam: th.awayTeam,
          publishedAt: th.publishedAt,
          league: th.league,
        }) ?? undefined;

        return {
          source: 'twitter' as const,
          source_account: th.sourceAccount,
          title: th.title,
          home_team: th.homeTeam,
          away_team: th.awayTeam,
          home_score: th.homeScore,
          away_score: th.awayScore,
          video_url: th.videoUrl,
          video_embed: th.videoEmbed,
          thumbnail_url: th.thumbnailUrl,
          match_key: matchKey,
          published_at: th.publishedAt,
          league: th.league,
          duration_seconds: th.durationSeconds,
        };
      });

      return {
        data: highlights,
        raw: twitterHighlights,
        source: 'twitter',
        extractedAt: new Date().toISOString(),
      };
    } catch (error) {
      logger.error('[TwitterExtractor] Error:', error);
      return {
        data: [],
        raw: null,
        source: 'twitter',
        extractedAt: new Date().toISOString(),
      };
    }
  }
}
