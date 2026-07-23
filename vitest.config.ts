import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/*/test/**/*.test.ts',
      'etl/**/*.test.ts',
      'test/**/*.test.ts',
      'workers/*/test/**/*.test.ts',
    ],
  },
});
