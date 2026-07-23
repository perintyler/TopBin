#!/usr/bin/env npx tsx
/**
 * Backfill Streamff and Streamain video_urls to direct CDN MP4s.
 *
 * Streamff: pure URL transform, no network (streamff.link/v/<id> → cdn.streamff.one/<id>.mp4)
 * Streamain: fetches embed page to scrape CDN MP4 URL (network call per highlight)
 *
 * Usage:
 *   npx tsx scripts/backfill-stream-urls.ts [--dry-run] [--local] [--streamff-only] [--streamain-only]
 */

import { execSync } from 'child_process';

const DRY_RUN = process.argv.includes('--dry-run');
const LOCAL = process.argv.includes('--local');
const STREAMFF_ONLY = process.argv.includes('--streamff-only');
const STREAMAIN_ONLY = process.argv.includes('--streamain-only');
const REMOTE_FLAG = LOCAL ? '--local' : '--remote';

// Streamain: concurrency limit to avoid hammering their server
const STREAMAIN_CONCURRENCY = 5;

interface Row {
  id: string;
  video_url: string;
}

function d1Query(sql: string): Row[] {
  const escaped = sql.replace(/'/g, "'\\''");
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error('CLOUDFLARE_API_TOKEN env var is required');
  const cmd = `CLOUDFLARE_API_TOKEN=${token} npx wrangler d1 execute footlama ${REMOTE_FLAG} --json --command '${escaped}'`;
  const out = execSync(cmd, { encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 });
  return JSON.parse(out)[0]?.results ?? [];
}

function d1Update(id: string, newUrl: string): 'updated' | 'duplicate' {
  // Check if another non-dead row already has this resolved URL
  const existing = d1Query(
    `SELECT id FROM highlights WHERE video_url = '${newUrl.replace(/'/g, "''")}' AND id != '${id}' AND video_dead = 0 LIMIT 1`
  );
  if (existing.length > 0) {
    // Duplicate — mark this row dead rather than violating the unique constraint
    const sql = `UPDATE highlights SET video_dead = 1 WHERE id = '${id}'`;
    const escaped = sql.replace(/'/g, "'\\''");
    const token = process.env.CLOUDFLARE_API_TOKEN;
    if (!token) throw new Error('CLOUDFLARE_API_TOKEN env var is required');
    const cmd = `CLOUDFLARE_API_TOKEN=${token} npx wrangler d1 execute footlama ${REMOTE_FLAG} --command '${escaped}'`;
    execSync(cmd, { encoding: 'utf-8' });
    return 'duplicate';
  }
  const sql = `UPDATE highlights SET video_url = '${newUrl.replace(/'/g, "''")}' WHERE id = '${id}'`;
  const escaped = sql.replace(/'/g, "'\\''");
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error('CLOUDFLARE_API_TOKEN env var is required');
  const cmd = `CLOUDFLARE_API_TOKEN=${token} npx wrangler d1 execute footlama ${REMOTE_FLAG} --command '${escaped}'`;
  execSync(cmd, { encoding: 'utf-8' });
  return 'updated';
}

function resolveStreamff(url: string): string | null {
  const m = url.match(/(?:streamff\.(?:link|com)|streamin\.link)\/v\/([a-zA-Z0-9]+)/);
  return m ? `https://cdn.streamff.one/${m[1]}.mp4` : null;
}

async function resolveStreamain(url: string): Promise<string | null> {
  const m = url.match(/streamain\.com\/(?:en\/)?([a-zA-Z0-9]+)\/watch/);
  if (!m) return null;
  try {
    const resp = await fetch(`https://streamain.com/embed/${m[1]}`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) return null;
    const html = await resp.text();
    const cdnMatch = html.match(/https?:\/\/cdn\.streamain\.com\/[^"'\s]+\.mp4/);
    return cdnMatch ? cdnMatch[0] : null;
  } catch {
    return null;
  }
}

async function runInBatches<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += concurrency) {
    const batch = items.slice(i, i + concurrency);
    results.push(...await Promise.all(batch.map(fn)));
  }
  return results;
}

async function main() {
  console.log(`Mode: ${DRY_RUN ? 'DRY RUN' : 'LIVE'}${LOCAL ? ' (local DB)' : ' (remote DB)'}\n`);

  // --- Streamff (pure transform) ---
  if (!STREAMAIN_ONLY) {
    console.log('=== Streamff/Streamin ===');
    const rows = d1Query(
      `SELECT id, video_url FROM highlights WHERE video_dead = 0 AND (video_url LIKE '%streamff%' OR video_url LIKE '%streamin.link%')`
    );
    console.log(`Found ${rows.length} highlights`);

    let updated = 0;
    for (const row of rows) {
      const resolved = resolveStreamff(row.video_url);
      if (!resolved) { console.log(`  SKIP (no match): ${row.video_url}`); continue; }
      console.log(`  ${row.id}: ${row.video_url}\n    → ${resolved}`);
      if (!DRY_RUN) {
        d1Update(row.id, resolved);
        updated++;
      }
    }
    console.log(`\nStreamff: ${DRY_RUN ? 'would update' : 'updated'} ${DRY_RUN ? rows.length : updated} rows\n`);
  }

  // --- Streamain (network fetch per URL) ---
  if (!STREAMFF_ONLY) {
    console.log('=== Streamain ===');
    const rows = d1Query(
      `SELECT id, video_url FROM highlights WHERE video_dead = 0 AND video_url LIKE '%streamain.com%' AND video_url NOT LIKE '%cdn.streamain.com%'`
    );
    console.log(`Found ${rows.length} highlights (concurrency: ${STREAMAIN_CONCURRENCY})\n`);

    let updated = 0;
    let dupes = 0;
    let failed = 0;
    let skipped = 0;

    await runInBatches(rows, STREAMAIN_CONCURRENCY, async (row) => {
      const resolved = await resolveStreamain(row.video_url);
      if (!resolved) {
        console.log(`  FAIL: ${row.id} — ${row.video_url}`);
        failed++;
        return;
      }
      if (resolved === row.video_url) { skipped++; return; }
      if (!DRY_RUN) {
        const outcome = d1Update(row.id, resolved);
        if (outcome === 'duplicate') {
          console.log(`  DUPE (marked dead): ${row.id}`);
          dupes++;
        } else {
          console.log(`  ${row.id}: → ${resolved}`);
          updated++;
        }
      } else {
        console.log(`  ${row.id}: → ${resolved}`);
        updated++;
      }
    });

    console.log(`\nStreamain: ${DRY_RUN ? 'would update' : 'updated'} ${updated}, dupes ${dupes}, failed ${failed}, skipped ${skipped}`);
  }
}

main().catch(err => { console.error(err); process.exit(1); });
