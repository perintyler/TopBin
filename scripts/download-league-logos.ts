#!/usr/bin/env npx tsx
// Downloads league logo PNGs from ESPN CDN to app/public/assets/leagues/.
// Covers every league in LEAGUE_SLUGS (i.e. all leagues the app can handle).
// Run with: pnpm tsx scripts/download-league-logos.ts

import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEAGUE_SLUGS } from '../packages/espn/src/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, '../app/public/assets/leagues');

mkdirSync(outDir, { recursive: true });

// Fetch the ESPN scoreboard for a league slug and extract the logo URL from the response.
async function fetchLogoUrl(slug: string): Promise<string | null> {
  const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard`;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      console.warn(`  ESPN API returned ${res.status} for slug "${slug}"`);
      return null;
    }
    const data = await res.json() as any;
    const logos: { href: string; rel?: string[] }[] = data?.leagues?.[0]?.logos ?? [];
    // Prefer the non-dark variant
    const logo = logos.find(l => !l.rel?.includes('dark')) ?? logos[0];
    return logo?.href ?? null;
  } catch (err) {
    console.warn(`  Failed to fetch ESPN scoreboard for "${slug}":`, err);
    return null;
  }
}

async function downloadImage(url: string, destPath: string): Promise<boolean> {
  try {
    const res = await fetch(url);
    if (!res.ok) {
      console.warn(`  Image fetch returned ${res.status} for ${url}`);
      return false;
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    writeFileSync(destPath, buffer);
    return true;
  } catch (err) {
    console.warn(`  Failed to download ${url}:`, err);
    return false;
  }
}

const codes = Object.keys(LEAGUE_SLUGS);
console.log(`Downloading logos for ${codes.length} leagues → ${outDir}\n`);

let downloaded = 0;
let skipped = 0;
let failed = 0;

for (const code of codes) {
  const slug = LEAGUE_SLUGS[code];
  const destPath = resolve(outDir, `${code.toLowerCase()}.png`);

  if (existsSync(destPath)) {
    console.log(`✓ ${code} (already exists)`);
    skipped++;
    continue;
  }

  process.stdout.write(`  ${code} (${slug}) … `);

  const logoUrl = await fetchLogoUrl(slug);
  if (!logoUrl) {
    console.log('no logo URL found');
    failed++;
    continue;
  }

  const ok = await downloadImage(logoUrl, destPath);
  if (ok) {
    console.log(`saved (${logoUrl})`);
    downloaded++;
  } else {
    failed++;
  }

  // Be polite to ESPN's API
  await new Promise(r => setTimeout(r, 300));
}

console.log(`\nDone. ${downloaded} downloaded, ${skipped} skipped, ${failed} failed.`);
