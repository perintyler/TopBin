/**
 * Lightweight KV mock for testing cache logic without Cloudflare runtime.
 */

interface CacheEntry {
  value: string;
  expiry: number | null;
}

export function createMockKV(): KVNamespace {
  const store = new Map<string, CacheEntry>();

  return {
    async get(key: string, type?: string): Promise<string | null> {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiry && Date.now() > entry.expiry) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    async put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
      const expiry = options?.expirationTtl
        ? Date.now() + options.expirationTtl * 1000
        : null;
      store.set(key, { value, expiry });
    },
    async delete(key: string): Promise<void> {
      store.delete(key);
    },
    async list(options?: { prefix?: string }): Promise<{ keys: Array<{ name: string }> }> {
      const prefix = options?.prefix ?? '';
      const keys = [...store.keys()]
        .filter(k => k.startsWith(prefix))
        .map(name => ({ name }));
      return { keys };
    },
    // Stubs for unused methods
    async getWithMetadata(): Promise<any> { return { value: null, metadata: null }; },
  } as unknown as KVNamespace;
}
