import { describe, it, expect, vi } from 'vitest';
import { getOrSet, invalidate, invalidatePrefix } from './cache';
import { createMockKV } from '../../test/helpers/mock-kv';

describe('getOrSet', () => {
  it('returns fetched value on cache miss', async () => {
    const kv = createMockKV();
    const fetchFn = vi.fn().mockResolvedValue({ items: [1, 2, 3] });

    const result = await getOrSet(kv, 'test-key', 300, fetchFn);

    expect(result.data).toEqual({ items: [1, 2, 3] });
    expect(result.hit).toBe(false);
    expect(fetchFn).toHaveBeenCalledOnce();
  });

  it('returns cached value on cache hit without calling fetchFn', async () => {
    const kv = createMockKV();
    const fetchFn = vi.fn().mockResolvedValue({ items: [1, 2, 3] });

    // First call — miss
    await getOrSet(kv, 'test-key', 300, fetchFn);
    fetchFn.mockClear();

    // Second call — hit
    const result = await getOrSet(kv, 'test-key', 300, fetchFn);

    expect(result.data).toEqual({ items: [1, 2, 3] });
    expect(result.hit).toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('re-fetches after TTL expires', async () => {
    const kv = createMockKV();
    const fetchFn = vi.fn()
      .mockResolvedValueOnce({ v: 1 })
      .mockResolvedValueOnce({ v: 2 });

    // First call
    await getOrSet(kv, 'ttl-key', 1, fetchFn); // 1 second TTL

    // Simulate TTL expiry by advancing time
    vi.useFakeTimers();
    vi.advanceTimersByTime(2000);

    const result = await getOrSet(kv, 'ttl-key', 1, fetchFn);

    expect(result.data).toEqual({ v: 2 });
    expect(result.hit).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(2);

    vi.useRealTimers();
  });

  it('uses waitUntil for cache writes when ctx is provided', async () => {
    const kv = createMockKV();
    const waitUntil = vi.fn();
    const ctx = { waitUntil } as unknown as ExecutionContext;
    const fetchFn = vi.fn().mockResolvedValue({ data: 'test' });

    await getOrSet(kv, 'ctx-key', 300, fetchFn, ctx);

    expect(waitUntil).toHaveBeenCalledOnce();
  });
});

describe('invalidate', () => {
  it('removes a cache entry', async () => {
    const kv = createMockKV();
    await kv.put('key1', JSON.stringify({ v: 1 }));

    await invalidate(kv, 'key1');

    const val = await kv.get('key1');
    expect(val).toBeNull();
  });
});

describe('invalidatePrefix', () => {
  it('removes all entries matching prefix', async () => {
    const kv = createMockKV();
    await kv.put('feed:1', JSON.stringify({ v: 1 }));
    await kv.put('feed:2', JSON.stringify({ v: 2 }));
    await kv.put('stats:1', JSON.stringify({ v: 3 }));

    await invalidatePrefix(kv, 'feed:');

    expect(await kv.get('feed:1')).toBeNull();
    expect(await kv.get('feed:2')).toBeNull();
    expect(await kv.get('stats:1')).not.toBeNull();
  });
});
