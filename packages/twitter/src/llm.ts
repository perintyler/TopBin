/**
 * LLM fallback extraction — batch-sends unresolved tweets to Claude Haiku.
 */

import Anthropic from '@anthropic-ai/sdk';
import type { TweetContext, TweetMatchResult } from './types';
import { logger } from '@topbin/observability';

let anthropic: Anthropic | null = null;
let _anthropicApiKey: string | undefined;

/** Allow callers to provide the API key explicitly (e.g. from Workers env bindings). */
export function setAnthropicApiKey(key: string) {
  _anthropicApiKey = key;
}

function getAnthropicClient(): Anthropic | null {
  if (anthropic) return anthropic;
  const key = _anthropicApiKey || process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  anthropic = new Anthropic({ apiKey: key });
  return anthropic;
}

/**
 * Batch LLM extraction — sends all unresolved tweets in a single prompt.
 * Falls back gracefully if no API key or on error.
 */
export async function extractMatchesFromTweetsBatch(
  tweets: TweetContext[],
): Promise<TweetMatchResult[]> {
  if (tweets.length === 0) return [];

  const client = getAnthropicClient();
  if (!client) {
    logger.warn('[tweet-extraction] No ANTHROPIC_API_KEY — skipping LLM extraction');
    return tweets.map(() => ({ home: 'Unknown', away: 'Unknown', league: 'Unknown' }));
  }

  const tweetDescriptions = tweets
    .map((t, i) => {
      const parts = [`Tweet ${i + 1}:`];
      parts.push(`  Account: @${t.account}`);
      parts.push(`  Text: ${t.text}`);
      if (t.hashtags.length > 0) parts.push(`  Hashtags: ${t.hashtags.map(h => '#' + h).join(' ')}`);
      if (t.mentions.length > 0) parts.push(`  Mentions: ${t.mentions.map(m => '@' + m).join(' ')}`);
      return parts.join('\n');
    })
    .join('\n\n');

  const prompt = `You are analyzing tweets from football (soccer) accounts to extract match information.

For each tweet, determine:
- home: The home team name (or the primary team referenced)
- away: The away/opposing team name
- homeScore: Score if mentioned (number or null)
- awayScore: Score if mentioned (number or null)
- league: The competition (Premier League, Champions League, Serie A, La Liga, Bundesliga, Ligue 1, MLS, etc.)

Context clues:
- The @account posting tells you the likely league (e.g. @premierleague → Premier League)
- @mentions of team handles indicate teams involved (e.g. @Wolves = Wolverhampton Wanderers)
- Player names can indicate teams (e.g. Mo Salah → Liverpool, David Raya → Arsenal)
- Venue names indicate teams (e.g. San Siro → AC Milan or Inter Milan, Anfield → Liverpool)
- If the tweet is NOT about a specific football match (e.g. a meeting, birthday, promo), return "Unknown" for both teams

${tweetDescriptions}

Respond with a JSON array of ${tweets.length} objects, one per tweet, in order. Each object has: home, away, homeScore (number|null), awayScore (number|null), league.
Return ONLY the JSON array, no other text.`;

  try {
    const response = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 1024,
      messages: [{ role: 'user', content: prompt }],
    });

    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map(b => b.text)
      .join('');

    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      logger.warn('[tweet-extraction] LLM response did not contain JSON array');
      return tweets.map(() => ({ home: 'Unknown', away: 'Unknown', league: 'Unknown' }));
    }

    const parsed = JSON.parse(jsonMatch[0]) as Array<{
      home?: string;
      away?: string;
      homeScore?: number | null;
      awayScore?: number | null;
      league?: string;
    }>;
    logger.info(
      `[tweet-extraction] LLM resolved ${parsed.filter(p => p.home && p.home !== 'Unknown').length}/${tweets.length} tweets`,
    );

    return parsed.map(p => ({
      home: p.home || 'Unknown',
      away: p.away || 'Unknown',
      homeScore: p.homeScore ?? undefined,
      awayScore: p.awayScore ?? undefined,
      league: p.league || 'Unknown',
    }));
  } catch (err) {
    logger.error(
      '[tweet-extraction] LLM extraction failed:',
      err instanceof Error ? err.message : err,
    );
    return tweets.map(() => ({ home: 'Unknown', away: 'Unknown', league: 'Unknown' }));
  }
}
