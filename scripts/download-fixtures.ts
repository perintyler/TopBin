#!/usr/bin/env npx tsx
/**
 * Downloads fixtures.json from R2 to packages/highlight-queue/test/fixtures/.
 * Uses the Cloudflare REST API directly (not wrangler CLI).
 *
 * Reads CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN from .env.
 *
 * Run with: pnpm test:setup
 */

import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const OUT_DIR = resolve(ROOT, 'packages/highlight-queue/test/fixtures');
const OUT_FILE = resolve(OUT_DIR, 'fixtures.json');

function loadEnv() {
  const envPath = resolve(ROOT, '.env');
  const raw = readFileSync(envPath, 'utf8');
  const env: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m) env[m[1].trim()] = m[2].trim();
  }
  return env;
}

const env = loadEnv();
const ACCOUNT_ID = env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = env.CLOUDFLARE_API_TOKEN;

if (!ACCOUNT_ID || !API_TOKEN) {
  console.error('Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN in .env');
  process.exit(1);
}

async function main() {
  const url = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/r2/buckets/footlama-fixtures/objects/highlight-queue/fixtures.json`;
  console.log('Downloading fixtures from R2…');
  const res = await fetch(url, {
    headers: { 'Authorization': `Bearer ${API_TOKEN}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`R2 download failed (${res.status}): ${text}`);
  }
  const body = await res.text();
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT_FILE, body);
  const count = JSON.parse(body).highlights?.length ?? '?';
  console.log(`Fixtures written to ${OUT_FILE} (${count} highlights)`);
}

main().catch(err => { console.error(err); process.exit(1); });
