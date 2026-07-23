import { build } from 'esbuild';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, '..');

await build({
  entryPoints: [join(rootDir, 'src/index.ts')],
  bundle: true,
  outfile: join(rootDir, 'dist/worker.js'),
  format: 'esm',
  platform: 'browser',
  target: 'esnext',
  external: ['node:*', '__STATIC_CONTENT_MANIFEST', 'cloudflare:*'],
  sourcemap: true,
  minify: false,
});

console.log('✅ Worker built successfully');
