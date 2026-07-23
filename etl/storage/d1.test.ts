import { describe, it, expect } from 'vitest';
import { checkSourcePriority } from './d1';

describe('checkSourcePriority', () => {
  it('fotmob overwrites sofascore (higher priority)', () => {
    expect(checkSourcePriority('sofascore', 'fotmob')).toBe(true);
  });

  it('fotmob overwrites espn (higher priority)', () => {
    expect(checkSourcePriority('espn', 'fotmob')).toBe(true);
  });

  it('sofascore overwrites espn (higher priority)', () => {
    expect(checkSourcePriority('espn', 'sofascore')).toBe(true);
  });

  it('sofascore does NOT overwrite fotmob (lower priority)', () => {
    expect(checkSourcePriority('fotmob', 'sofascore')).toBe(false);
  });

  it('espn does NOT overwrite fotmob (lower priority)', () => {
    expect(checkSourcePriority('fotmob', 'espn')).toBe(false);
  });

  it('espn does NOT overwrite sofascore (lower priority)', () => {
    expect(checkSourcePriority('sofascore', 'espn')).toBe(false);
  });

  it('same source overwrites itself (equal priority)', () => {
    expect(checkSourcePriority('fotmob', 'fotmob')).toBe(true);
    expect(checkSourcePriority('sofascore', 'sofascore')).toBe(true);
    expect(checkSourcePriority('espn', 'espn')).toBe(true);
  });

  it('unknown new source never overwrites', () => {
    expect(checkSourcePriority('fotmob', 'unknown-source')).toBe(false);
    expect(checkSourcePriority('espn', 'unknown-source')).toBe(false);
  });

  it('any known source overwrites unknown existing', () => {
    expect(checkSourcePriority('unknown-source', 'fotmob')).toBe(true);
    expect(checkSourcePriority('unknown-source', 'sofascore')).toBe(true);
    expect(checkSourcePriority('unknown-source', 'espn')).toBe(true);
  });
});

describe('cron Promise.allSettled behavior', () => {
  it('all three crons are called even if one throws', async () => {
    const calls: string[] = [];
    const crons = [
      async () => { calls.push('a'); throw new Error('fail'); },
      async () => { calls.push('b'); },
      async () => { calls.push('c'); },
    ];

    const results = await Promise.allSettled(crons.map(fn => fn()));
    expect(calls).toEqual(['a', 'b', 'c']);
    expect(results[0].status).toBe('rejected');
    expect(results[1].status).toBe('fulfilled');
    expect(results[2].status).toBe('fulfilled');
  });

  it('all three crons are called even if one hangs (with timeout)', async () => {
    const calls: string[] = [];

    const withTimeout = <T>(fn: () => Promise<T>, ms: number): Promise<T> =>
      Promise.race([
        fn(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('timeout')), ms)
        ),
      ]);

    const crons = [
      () => new Promise<void>((resolve) => { calls.push('a'); setTimeout(resolve, 5000); }),
      async () => { calls.push('b'); },
      async () => { calls.push('c'); },
    ];

    const results = await Promise.allSettled(
      crons.map(fn => withTimeout(fn, 50))
    );

    expect(calls).toEqual(['a', 'b', 'c']);
    expect(results[0].status).toBe('rejected');
    expect(results[1].status).toBe('fulfilled');
    expect(results[2].status).toBe('fulfilled');
  });
});
