import { describe, it, expect } from 'vitest';
import { matchVideosToGames, type MatchInput } from '../src/rss/matcher.js';
import type { RSSVideoEntry } from '../src/rss/parser.js';
import type { VideoDetails } from '../src/duration.js';

const match: MatchInput = {
  id: '1',
  homeTeam: 'Arsenal',
  awayTeam: 'Chelsea',
  utcDate: '2026-03-09T15:00:00Z',
  competitionCode: 'PL',
  competition: 'Premier League',
  status: 'FINISHED',
  homeScore: 2,
  awayScore: 1,
};

function makeVideo(overrides: Partial<RSSVideoEntry> = {}): RSSVideoEntry {
  return {
    videoId: 'abc123',
    title: 'Arsenal vs Chelsea | HIGHLIGHTS | Premier League',
    channelName: 'Premier League',
    channelId: 'UCG5q',
    publishedAt: '2026-03-09T20:00:00Z',
    ...overrides,
  };
}

function makeDetails(videoId: string, secs: number, views = 100000): VideoDetails {
  return { videoId, durationSeconds: secs, duration: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, viewCount: views };
}

describe('matchVideosToGames', () => {
  it('requires playable metadata and excludes pre-kickoff videos and discussion', () => {
    const details = new Map([['abc123', makeDetails('abc123', 300)]]);
    expect(matchVideosToGames([makeVideo()], [match], new Map())).toEqual([]);
    for (const video of [
      makeVideo({ publishedAt: '2026-03-09T14:30:00Z' }),
      makeVideo({ title: 'Arsenal vs Chelsea | Post-match reaction' }),
      makeVideo({ isShort: true }),
    ]) {
      expect(matchVideosToGames([video], [match], details)).toEqual([]);
    }
    details.get('abc123')!.embeddable = false;
    expect(matchVideosToGames([makeVideo()], [match], details)).toEqual([]);
  });

  it('matches a highlight video to a game', () => {
    const video = makeVideo();
    const details = new Map([['abc123', makeDetails('abc123', 600)]]);
    const results = matchVideosToGames([video], [match], details);

    expect(results).toHaveLength(1);
    expect(results[0].match.id).toBe('1');
    expect(results[0].video.videoId).toBe('abc123');
    expect(results[0].score).toBeGreaterThanOrEqual(30);
  });

  it('picks the higher-scored video when multiple match', () => {
    const v1 = makeVideo({ videoId: 'v1', title: 'Arsenal vs Chelsea HIGHLIGHTS' });
    const v2 = makeVideo({ videoId: 'v2', title: 'Arsenal vs Chelsea | Extended Highlights | All Goals' });
    const details = new Map([
      ['v1', makeDetails('v1', 300, 5000)],
      ['v2', makeDetails('v2', 600, 500000)],
    ]);

    const results = matchVideosToGames([v1, v2], [match], details);
    expect(results).toHaveLength(1);
    expect(results[0].video.videoId).toBe('v2');
  });

  it('rejects videos published before the match', () => {
    const video = makeVideo({ publishedAt: '2026-03-08T10:00:00Z' });
    const details = new Map([['abc123', makeDetails('abc123', 600)]]);
    const results = matchVideosToGames([video], [match], details);
    expect(results).toHaveLength(0);
  });

  it('rejects videos with no team name match', () => {
    const video = makeVideo({ title: 'Best Premier League Goals of the Week' });
    const details = new Map([['abc123', makeDetails('abc123', 600)]]);
    const results = matchVideosToGames([video], [match], details);
    expect(results).toHaveLength(0);
  });

  it('rejects videos with only one team name', () => {
    const video = makeVideo({ title: 'Arsenal vs Liverpool | HIGHLIGHTS' });
    const details = new Map([['abc123', makeDetails('abc123', 600)]]);
    const results = matchVideosToGames([video], [match], details);
    expect(results).toHaveLength(0); // Chelsea not in title
  });

  it('skips non-FINISHED matches', () => {
    const scheduled = { ...match, status: 'SCHEDULED' };
    const video = makeVideo();
    const details = new Map([['abc123', makeDetails('abc123', 600)]]);
    const results = matchVideosToGames([video], [scheduled], details);
    expect(results).toHaveLength(0);
  });

  it('filters shorts by duration <= 60s', () => {
    const video = makeVideo({ title: 'Arsenal vs Chelsea Goals #shorts' });
    const longDetails = new Map([['abc123', makeDetails('abc123', 300)]]);
    const shortDetails = new Map([['abc123', makeDetails('abc123', 45)]]);

    expect(matchVideosToGames([video], [match], longDetails, { shorts: true })).toHaveLength(0);
    expect(matchVideosToGames([video], [match], shortDetails, { shorts: true })).toHaveLength(1);
  });

  it('filters long-form by duration >= 60s', () => {
    const video = makeVideo();
    const shortDetails = new Map([['abc123', makeDetails('abc123', 30)]]);
    const longDetails = new Map([['abc123', makeDetails('abc123', 600)]]);

    expect(matchVideosToGames([video], [match], shortDetails)).toHaveLength(0);
    expect(matchVideosToGames([video], [match], longDetails)).toHaveLength(1);
  });
});
