#!/usr/bin/env npx tsx
/**
 * Backfill dead ESPN wsc-style highlights with HLS URLs derived from their stored MP4 URL.
 *
 * wsc MP4 URLs expire within ~2 weeks, but the corresponding HLS stream lasts longer.
 * The UUID embedded in the MP4 URL is the same UUID used in the HLS URL, so we can
 * construct the HLS URL directly without any ESPN API calls.
 *
 * MP4:  media.video-cdn.espn.com/motion/wsc/2026/0405/<uuid>/<uuid>_720p30_2896k.mp4
 * HLS:  service-pkgespn.akamaized.net/opp/hls/espn/wsc/2026/0405/<uuid>/<uuid>/playlist.m3u8
 *
 * Usage:
 *   npx tsx scripts/backfill-espn-wsc-hls.ts [--dry-run] [--local]
 */

import { execSync } from 'child_process';

const DRY_RUN = process.argv.includes('--dry-run');
const LOCAL = process.argv.includes('--local');
const REMOTE_FLAG = LOCAL ? '--local' : '--remote';

function d1Query(sql: string): unknown[] {
  const escaped = sql.replace(/'/g, "'\\''");
  const cmd = `npx wrangler d1 execute footlama ${REMOTE_FLAG} --json --command '${escaped}'`;
  const out = execSync(cmd, { encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 });
  const parsed = JSON.parse(out);
  return parsed[0]?.results ?? [];
}

function d1Exec(sql: string): void {
  const escaped = sql.replace(/'/g, "'\\''");
  const cmd = `npx wrangler d1 execute footlama ${REMOTE_FLAG} --command '${escaped}'`;
  execSync(cmd, { encoding: 'utf-8' });
}

/** Convert a wsc MP4 URL to its HLS equivalent.
 *  MP4:  .../motion/wsc/2026/0405/<uuid>/<uuid>_720p30_2896k.mp4
 *  HLS:  .../opp/hls/espn/wsc/2026/0405/<uuid>/<uuid>/playlist.m3u8
 */
function mp4ToHls(mp4Url: string): string | null {
  // Extract: /motion/wsc/<year>/<mmdd>/<uuid>/
  const m = mp4Url.match(/\/motion\/wsc\/(\d{4})\/(\d{4})\/([0-9a-f-]{36})\//i);
  if (!m) return null;
  const [, year, mmdd, uuid] = m;
  return `https://service-pkgespn.akamaized.net/opp/hls/espn/wsc/${year}/${mmdd}/${uuid}/${uuid}/playlist.m3u8`;
}

interface DeadRow {
  id: string;
  title: string;
  video_url: string;
}

async function main() {
  console.log(DRY_RUN ? '=== DRY RUN ===' : '=== BACKFILL ===');
  console.log(`Target: ${LOCAL ? 'local' : 'remote'} D1\n`);

  const rows = d1Query(`
    SELECT id, title, video_url
    FROM highlights
    WHERE source = 'espn'
      AND video_dead = 1
      AND video_url LIKE '%/motion/wsc/%'
    ORDER BY published_at DESC
  `) as DeadRow[];

  console.log(`Found ${rows.length} dead ESPN wsc highlights to fix\n`);

  let fixed = 0;
  let failed = 0;
  let alive = 0;

  for (const row of rows) {
    const hlsUrl = mp4ToHls(row.video_url);
    if (!hlsUrl) {
      console.log(`  SKIP ${row.title} — can't derive HLS URL from: ${row.video_url}`);
      failed++;
      continue;
    }

    // Verify the HLS is actually alive before updating
    process.stdout.write(`  ${row.title}... `);
    try {
      const res = await fetch(hlsUrl, { method: 'HEAD', signal: AbortSignal.timeout(6000) });
      if (!res.ok) {
        console.log(`dead (${res.status})`);
        failed++;
        continue;
      }
    } catch {
      console.log('unreachable');
      failed++;
      continue;
    }

    alive++;
    if (!DRY_RUN) {
      try {
        const escapedHls = hlsUrl.replace(/'/g, "''");
        d1Exec(`UPDATE highlights SET video_url = '${escapedHls}', video_dead = 0 WHERE id = '${row.id}'`);
        console.log(`-> HLS`);
        fixed++;
      } catch (err) {
        const msg = err instanceof Error ? err.message.split('\n')[0] : String(err);
        console.log(`UPDATE failed: ${msg}`);
        failed++;
      }
    } else {
      console.log(`-> HLS (dry run)`);
      fixed++;
    }
  }

  console.log(`\n=== Done ===`);
  console.log(`HLS alive: ${alive}`);
  console.log(`Fixed:     ${fixed}`);
  console.log(`Dead/skip: ${failed}`);
}

main().catch(err => { console.error(err); process.exit(1); });
