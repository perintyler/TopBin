#!/usr/bin/env npx tsx
/**
 * Backfill ScoreBat match page highlights.
 *
 * Finds all highlights where:
 *   - source = 'scorebat'
 *   - video_embed IS NULL
 *   - video_url is a ScoreBat match page (contains 'scorebat.com' and 'live-stream')
 *   - video_dead = 0
 *
 * For each, resolves via the ScoreBat match feed API to get the YouTube video ID,
 * then updates the D1 row with the YouTube embed + watch URL.
 *
 * Usage:
 *   npx tsx scripts/backfill-scorebat-match-pages.ts [--dry-run]
 */

import { resolveMatchPage, extractMatchSlugs } from '../packages/scorebat/src/index.js';
import { execSync } from 'child_process';

const DRY_RUN = process.argv.includes('--dry-run');

function d1Query(sql: string): unknown[] {
  const escaped = sql.replace(/'/g, "'\\''");
  const cmd = `npx wrangler d1 execute footlama --remote --json --command '${escaped}'`;
  const out = execSync(cmd, { encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 });
  const parsed = JSON.parse(out);
  return parsed[0]?.results ?? [];
}

function d1Exec(sql: string): void {
  const escaped = sql.replace(/'/g, "'\\''");
  const cmd = `npx wrangler d1 execute footlama --remote --command '${escaped}'`;
  execSync(cmd, { encoding: 'utf-8' });
}

async function main() {
  console.log(DRY_RUN ? '=== DRY RUN ===' : '=== BACKFILL ===');

  const rows = d1Query(`
    SELECT uuid, title, video_url
    FROM highlights
    WHERE source = 'scorebat'
      AND video_embed IS NULL
      AND video_url LIKE '%scorebat.com%live-stream%'
      AND video_dead = 0
  `) as { uuid: string; title: string; video_url: string }[];

  console.log(`Found ${rows.length} highlights to backfill\n`);

  let resolved = 0;
  let dead = 0;
  let failed = 0;

  for (const row of rows) {
    const slugs = extractMatchSlugs(row.video_url);
    if (!slugs) {
      console.log(`  SKIP ${row.title} — can't parse slugs from ${row.video_url}`);
      failed++;
      continue;
    }

    process.stdout.write(`  ${row.title} (${slugs[0]} vs ${slugs[1]})... `);

    try {
      const videos = await resolveMatchPage(row.video_url);

      if (videos.length === 0) {
        console.log('NO VIDEOS → marking dead');
        if (!DRY_RUN) {
          d1Exec(`UPDATE highlights SET video_dead = 1 WHERE uuid = '${row.uuid}'`);
        }
        dead++;
        continue;
      }

      const yt = videos.find(v => v.serviceCode === 'bt');
      if (!yt) {
        console.log(`no YouTube video (services: ${videos.map(v => v.serviceCode).join(', ')})`);
        failed++;
        continue;
      }

      const embedUrl = `https://www.youtube.com/embed/${yt.sourceId}?rel=0&modestbranding=1&playsinline=1&showinfo=0&iv_load_policy=3&disablekb=1&autoplay=1&mute=1`;
      const watchUrl = `https://www.youtube.com/watch?v=${yt.sourceId}`;
      const embedHtml = `<iframe src="${embedUrl}" width="100%" height="100%" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;

      console.log(`→ YouTube ${yt.sourceId}`);

      if (!DRY_RUN) {
        const escapedEmbed = embedHtml.replace(/'/g, "''");
        try {
          d1Exec(`UPDATE highlights SET video_url = '${watchUrl}', video_embed = '${escapedEmbed}' WHERE uuid = '${row.uuid}'`);
        } catch {
          // UNIQUE constraint on (source, video_url) — another highlight already has this YouTube URL.
          // Just set the embed and keep the original ScoreBat URL so it plays via embed.
          d1Exec(`UPDATE highlights SET video_embed = '${escapedEmbed}' WHERE uuid = '${row.uuid}'`);
        }
      }
      resolved++;
    } catch (e) {
      console.log(`ERROR: ${(e as Error).message}`);
      failed++;
    }

    // Rate limit — don't hammer ScoreBat
    await new Promise(r => setTimeout(r, 500));
  }

  console.log(`\n=== Results ===`);
  console.log(`  Resolved: ${resolved}`);
  console.log(`  Dead:     ${dead}`);
  console.log(`  Failed:   ${failed}`);
  console.log(`  Total:    ${rows.length}`);
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
