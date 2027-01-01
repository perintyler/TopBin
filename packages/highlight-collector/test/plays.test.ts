import { it, expect, vi } from 'vitest';
import { pitchPreview, playCandidate, fixtureForPost, showsPitch, isSinglePlay } from '../src/plays';
import type { Match } from '../src/types';
import type { TwitterHighlight } from '@topbin/twitter';

it('requires a timed action clip and rejects promotional and historical posts', () => {
  expect(playCandidate('What a volley!', 24)).toBe(true);
  for (const title of ['Goal of the season', 'Training saves', 'Goal reaction', 'OTD: goal!', 'Tickets ⚽']) {
    expect(playCandidate(title, 24)).toBe(false);
  }
  for (const duration of [undefined, 6, 61]) expect(playCandidate('Goal!', duration)).toBe(false);
});

it('links next-day clips to a unique played match involving the account', () => {
  const post = { publishedAt: '2026-12-31T09:00Z', homeTeam: 'Unknown', awayTeam: 'Unknown' } as TwitterHighlight;
  const game = { utc_date: '2026-12-30T20:00Z', home_team: 'Arsenal', away_team: 'Liverpool', status: 'FINISHED' } as Match;
  const future = { ...game, utc_date: '2026-12-31T15:00Z' };
  expect(fixtureForPost(post, [game, future], 'Liverpool')).toBe(game);
  expect(fixtureForPost(post, [future], 'Liverpool')).toBeUndefined();
  expect(fixtureForPost(post, [game, game], 'Liverpool')).toBeUndefined();
  expect(fixtureForPost(post, [game], 'Chelsea')).toBeUndefined();
});

it('requires turf across the image', () => {
  const data = new Uint8Array(90 * 90 * 4);
  for (let i = 0; i < data.length; i += 4) data.set([80, 150, 60, 255], i);
  expect(showsPitch({ data, width: 90, height: 90 })).toBe(true);
  data.fill(0, 0, 90 * 72 * 4);
  expect(showsPitch({ data, width: 90, height: 90 })).toBe(false);
});

it('excludes restricted video and discussion from ESPN plays', () => {
  const clip = { headline: 'A great save', duration: 30, coverageType: 'OnePlay' };
  expect(isSinglePlay(clip, 'clip.mp4')).toBe(true);
  expect(isSinglePlay(clip, 'US_ONLY.mp4')).toBe(false);
  expect(isSinglePlay({ ...clip, geoRestrictions: ['US'] }, 'clip.mp4')).toBe(false);
  expect(isSinglePlay({ ...clip, headline: 'Why the goal stood' }, 'clip.mp4')).toBe(false);
});

it('has a fixture mapping for each enabled club account', async () => {
  const { TWITTER_CONFIG } = await import('../src/extractors/twitter-accounts');
  const { HANDLE_TO_TEAM } = await import('@topbin/twitter');
  const missing = TWITTER_CONFIG.accounts.filter(a => a.enabled && ['mls', 'club'].includes(a.category)
    && !HANDLE_TO_TEAM[a.handle.toLowerCase()]);
  expect(missing).toEqual([]);
});

it('limits timeline requests to clubs with a possible fixture and league accounts', async () => {
  const { hasRecentFixture } = await import('../src/plays');
  const games = [{ utc_date: '2026-12-30T20:00Z', home_team: 'Arsenal', away_team: 'Liverpool', status: 'FINISHED' } as Match];
  const now = Date.parse('2026-12-31T09:00Z');
  expect(hasRecentFixture(games, now, 'Liverpool')).toBe(true);
  expect(hasRecentFixture(games, now, 'Chelsea')).toBe(false);
  expect(hasRecentFixture(games, now)).toBe(true);
  expect(hasRecentFixture(games, now - 86400000)).toBe(false);
  expect(hasRecentFixture(games, now + 6 * 86400000)).toBe(false);
});

it('requests only trusted JPEG thumbnails and rejects redirects without following them', async () => {
  const request = vi.fn().mockResolvedValue(new Response(null, { status: 302 }));
  vi.stubGlobal('fetch', request);
  try {
    expect(await pitchPreview('https://example.org/video.jpg')).toBe(false);
    expect(request).not.toHaveBeenCalled();
    await expect(pitchPreview('https://pbs.twimg.com/thumb/image.jpg')).rejects.toThrow('HTTP 302');
    expect(request).toHaveBeenCalledWith('https://pbs.twimg.com/thumb/image?format=jpg&name=small',
      expect.objectContaining({ redirect: 'manual' }));
  } finally {
    vi.unstubAllGlobals();
  }
});

it('matches a league clip by a unique scorer even if given and family names are reversed', () => {
  const post = { sourceAccount: 'SkyBetChamp', title: 'Ji-sung Eom with a ROCKET', publishedAt: '2026-12-29T23:28Z' } as TwitterHighlight;
  const game = { competition_code: 'ELC', utc_date: '2026-12-29T20:00Z', status: 'FINISHED',
    events: JSON.stringify([{ type: 'goal', player: 'Eom Ji-Sung' }]) } as unknown as Match;
  expect(fixtureForPost(post, [game])).toBe(game);
  expect(fixtureForPost(post, [game, game])).toBeUndefined();
  expect(playCandidate('A late winner from back in March 2019', 20)).toBe(false);
});
