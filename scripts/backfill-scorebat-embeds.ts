#!/usr/bin/env npx tsx
/**
 * Batch-resolve unresolved ScoreBat embeds to YouTube/Dailymotion URLs.
 *
 * Finds all highlights where video_embed contains a raw ScoreBat embed iframe
 * (not yet resolved to YouTube/Dailymotion), resolves each via the ScoreBat
 * decryption chain, and updates the D1 row with the resolved embed + watch URL.
 *
 * Usage:
 *   npx tsx scripts/backfill-scorebat-embeds.ts [--dry-run] [--local]
 */

import { resolveVideo, extractEmbedId } from '../packages/scorebat/src/index.js';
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

async function main() {
  console.log(DRY_RUN ? '=== DRY RUN ===' : '=== BACKFILL ===');
  console.log(`Target: ${LOCAL ? 'local' : 'remote'} D1\n`);

  const rows = d1Query(`
    SELECT uuid, id, title, video_url, video_embed
    FROM highlights
    WHERE video_embed LIKE '%scorebat.com/embed%'
      AND video_embed NOT LIKE '%youtube.com%'
      AND video_embed NOT LIKE '%dailymotion.com%'
      AND video_dead = 0
  `) as { uuid: string; id: string; title: string; video_url: string; video_embed: string }[];

  console.log(`Found ${rows.length} unresolved ScoreBat embeds\n`);

  let resolved = 0;
  let failed = 0;
  let dead = 0;

  for (const row of rows) {
    const embedId = extractEmbedId(row.video_embed);
    if (!embedId) {
      console.log(`  SKIP ${row.title} — can't extract embed ID`);
      failed++;
      continue;
    }

    process.stdout.write(`  ${row.title} (${embedId})... `);

    try {
      const result = await resolveVideo(embedId);

      if (!result) {
        console.log('FAILED — could not resolve');
        failed++;
        continue;
      }

      if (result.serviceCode === 'bt') {
        // YouTube
        const embedHtml = `<iframe src="${result.embedUrl}" width="100%" height="100%" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
        console.log(`-> YouTube ${result.id}`);

        if (!DRY_RUN) {
          const escapedEmbed = embedHtml.replace(/'/g, "''");
          const escapedFallback = row.video_embed.replace(/'/g, "''");
          try {
            d1Exec(`UPDATE highlights SET video_url = '${result.watchUrl}', video_embed = '${escapedEmbed}', video_embed_fallback = '${escapedFallback}' WHERE uuid = '${row.uuid}'`);
          } catch {
            // UNIQUE constraint — just update embed, keep original URL
            d1Exec(`UPDATE highlights SET video_embed = '${escapedEmbed}', video_embed_fallback = '${escapedFallback}' WHERE uuid = '${row.uuid}'`);
          }
        }
        resolved++;
      } else {
        // Non-YouTube (Dailymotion, external link, etc.)
        const embedHtml = `<iframe src="${result.embedUrl}" width="100%" height="100%" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
        console.log(`-> ${result.service} (${result.serviceCode})`);

        if (!DRY_RUN) {
          const escapedEmbed = embedHtml.replace(/'/g, "''");
          const escapedFallback = row.video_embed.replace(/'/g, "''");
          d1Exec(`UPDATE highlights SET video_embed = '${escapedEmbed}', video_embed_fallback = '${escapedFallback}' WHERE uuid = '${row.uuid}'`);
        }
        resolved++;
      }
    } catch (e) {
      console.log(`ERROR: ${(e as Error).message}`);
      failed++;
    }

    // Rate limit
    await new Promise(r => setTimeout(r, 500));
  }

  console.log(`\n=== Results ===`);
  console.log(`  Resolved: ${resolved}`);
  console.log(`  Failed:   ${failed}`);
  console.log(`  Total:    ${rows.length}`);
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
