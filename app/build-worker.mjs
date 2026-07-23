import { build } from 'esbuild';

await build({
  entryPoints: ['worker.ts'],
  bundle: true,
  outfile: 'dist/worker.js',
  format: 'esm',
  platform: 'browser',
  target: 'esnext',
  external: ['node:*', '__STATIC_CONTENT_MANIFEST'],
  sourcemap: true,
  minify: false,
});

console.log('✅ Worker built successfully');
