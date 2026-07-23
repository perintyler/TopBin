/**
 * KV-backed cache with TTL and cache metadata for observability.
 */

import { trackCacheOperation } from './metrics';

export interface CacheResult<T> {
  data: T;
  hit: boolean;
}

/**
 * Get a value from KV cache, or compute and store it.
 * Uses expirationTtl (seconds) for TTL.
 * Cache writes are deferred via ctx.waitUntil() when provided.
 */
export async function getOrSet<T>(
  kv: KVNamespace,
  key: string,
  ttlSeconds: number,
  fetchFn: () => Promise<T>,
  ctx?: ExecutionContext
): Promise<CacheResult<T>> {
  const keyPrefix = key.split(':')[0] || key;
  const cached = await kv.get(key, 'text');
  if (cached !== null) {
    try {
      trackCacheOperation(keyPrefix, 'get', true);
      return { data: JSON.parse(cached) as T, hit: true };
    } catch {
      // Corrupted cache entry, fall through to re-fetch
    }
  }

  trackCacheOperation(keyPrefix, 'get', false);
  const data = await fetchFn();
  const writePromise = kv.put(key, JSON.stringify(data), { expirationTtl: ttlSeconds });

  if (ctx) {
    ctx.waitUntil(writePromise);
  } else {
    await writePromise;
  }

  return { data, hit: false };
}

/**
 * Invalidate a cache key.
 */
export async function invalidate(kv: KVNamespace, key: string): Promise<void> {
  await kv.delete(key);
}

/**
 * Invalidate all cache keys matching a prefix by listing and deleting.
 */
export async function invalidatePrefix(kv: KVNamespace, prefix: string): Promise<void> {
  let cursor: string | undefined;
  do {
    const list = await kv.list({ prefix, cursor });
    await Promise.all(list.keys.map((k) => kv.delete(k.name)));
    cursor = list.list_complete ? undefined : list.cursor;
  } while (cursor);
}
