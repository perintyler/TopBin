/**
 * Lightweight D1 mock for testing storage logic without Cloudflare runtime.
 * Supports prepare().bind().first/all/run patterns.
 */

export interface MockRow {
  [key: string]: unknown;
}

export interface MockD1Options {
  tables?: Record<string, MockRow[]>;
}

export function createMockD1(options: MockD1Options = {}) {
  const tables = options.tables ?? {};

  return {
    tables,
    prepare(sql: string) {
      let bindings: unknown[] = [];
      return {
        bind(...args: unknown[]) {
          bindings = args;
          return this;
        },
        async first<T = MockRow>(): Promise<T | null> {
          return null as T | null;
        },
        async all<T = MockRow>(): Promise<{ results: T[] }> {
          return { results: [] as T[] };
        },
        async run(): Promise<{ meta: { changes: number } }> {
          return { meta: { changes: 1 } };
        },
      };
    },
    async batch(stmts: any[]): Promise<any[]> {
      return stmts.map(() => ({ results: [], meta: { changes: 1 } }));
    },
  };
}
