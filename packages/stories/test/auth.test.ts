import { afterEach, expect, it, vi } from 'vitest';
import { generateStory } from '../src/index';

afterEach(() => vi.unstubAllGlobals());

it.each([401, 403])('stops after a single authentication failure (%i)', async status => {
  const request = vi.fn(async () => new Response('denied', { status }));
  vi.stubGlobal('fetch', request);
  await expect(generateStory({
    job: { matchKey: 'PL:a:b', homeTeam: 'A', awayTeam: 'B', league: 'PL', highlights: [] },
    matchData: null, matchStats: [], anthropicApiKey: 'invalid',
  })).rejects.toThrow(`Anthropic API ${status}`);
  expect(request).toHaveBeenCalledTimes(1);
});
