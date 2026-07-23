// Discovery Workflow — polls for matches, publishes to queue for game processing
// Runs every 3 hours via cron

import { WorkflowEntrypoint, WorkflowStep, WorkflowEvent } from 'cloudflare:workers';
import { D1Storage } from '../storage/d1';
import { R2Storage } from '../storage/r2';
import { FootballDataExtractor } from '../extractors/matches/football-data';
import { EspnMatchExtractor } from '../extractors/matches/espn';
import { normalizeTeamName } from '@topbin/matching';
import { logger } from '@topbin/observability';

interface Env {
  DB: D1Database;
  ETL_RAW_DATA: R2Bucket;
  FOOTBALL_DATA_API_KEY?: string;
  GAME_WORKFLOW: Workflow;
  MATCH_READY_QUEUE?: Queue;
  AXIOM_API_TOKEN?: string;
  ENVIRONMENT?: string;
}

interface DiscoveryParams {
  date: string;
}

const INTERNATIONAL_CODES = new Set(['INT', 'UNL', 'WCQ', 'CONCACAF_NL']);

const NOTABLE_NATIONAL_TEAMS = new Set([
  'argentina', 'france', 'brazil', 'england', 'belgium', 'netherlands', 'portugal',
  'spain', 'italy', 'germany', 'croatia', 'morocco', 'colombia', 'uruguay', 'mexico',
  'usa', 'united states', 'japan', 'south korea', 'korea republic', 'senegal', 'denmark',
  'switzerland', 'austria', 'wales', 'poland', 'turkey', 'sweden', 'czech republic',
  'ukraine', 'hungary', 'scotland', 'norway', 'serbia', 'nigeria', 'cameroon', 'ghana',
  'egypt', 'algeria', 'tunisia', 'ivory coast', 'cote divoire', 'canada', 'australia',
  'iran', 'qatar', 'saudi arabia', 'ecuador', 'paraguay', 'chile', 'peru', 'costa rica',
  'panama', 'jamaica', 'honduras', 'greece', 'romania', 'republic of ireland', 'ireland',
  'iceland', 'north macedonia', 'slovenia', 'slovakia', 'albania', 'georgia', 'israel',
]);

function isNotableInternational(matchKey: string, homeTeam: string, awayTeam: string): boolean {
  const code = matchKey.split(':')[0];
  if (!INTERNATIONAL_CODES.has(code)) return true; // club match — always notable
  const home = normalizeTeamName(homeTeam);
  const away = normalizeTeamName(awayTeam);
  return NOTABLE_NATIONAL_TEAMS.has(home) || NOTABLE_NATIONAL_TEAMS.has(away);
}

export class DiscoveryWorkflow extends WorkflowEntrypoint<Env, DiscoveryParams> {
  async run(event: WorkflowEvent<DiscoveryParams>, step: WorkflowStep) {
    const { date } = event.payload;

    logger.configure(this.env);
    logger.resetTags();
    logger.setTags({ worker: 'etl', workflow: 'discovery', date });

    const d1 = new D1Storage(this.env.DB);
    const r2 = new R2Storage(this.env.ETL_RAW_DATA);

    const importId = await step.do('create-import', () => d1.createImport('discovery'));

    // Extract matches from football-data.org
    const fdResult = await step.do('extract-football-data', async () => {
      const extractor = new FootballDataExtractor({ FOOTBALL_DATA_API_KEY: this.env.FOOTBALL_DATA_API_KEY });
      const result = await extractor.extract(date);
      logger.info(`football-data: ${result.data.length} matches`);
      return { matches: result.data, raw: result.raw } as any;
    }) as { matches: Array<{ match_key: string; status: string; [k: string]: unknown }>; raw: unknown };

    // Extract matches from ESPN (no auth required)
    const espnResult = await step.do('extract-espn', async () => {
      const extractor = new EspnMatchExtractor();
      const result = await extractor.extract(date);
      logger.info(`espn: ${result.data.length} matches`);
      return { matches: result.data, raw: result.raw } as any;
    }) as { matches: Array<{ match_key: string; status: string; [k: string]: unknown }>; raw: unknown };

    // Merge — dedup by match_key, keeping first occurrence (football-data first)
    const seen = new Set<string>();
    const allMatches: typeof fdResult.matches = [];
    for (const m of [...fdResult.matches, ...espnResult.matches]) {
      if (!seen.has(m.match_key)) {
        seen.add(m.match_key);
        allMatches.push(m);
      }
    }
    logger.info(`Merged: ${allMatches.length} unique matches (fd=${fdResult.matches.length}, espn=${espnResult.matches.length})`);

    // Archive
    await step.do('archive', () => r2.archiveMatches(date, importId, { footballData: fdResult.raw, espn: espnResult.raw }));

    // Load to D1
    await step.do('load', () => d1.insertMatches(allMatches as any, importId));

    // Find finished matches missing stories
    const missingStoryKeys = await step.do('find-missing-stories', async () => {
      const { results: missingStoryRows } = await this.env.DB.prepare(`
        SELECT m.match_key, m.home_team, m.away_team FROM matches m
        LEFT JOIN stories s ON s.match_key = m.match_key
        WHERE m.utc_date >= datetime('now', '-3 days')
          AND m.status = 'FINISHED'
          AND s.match_key IS NULL
      `).all();
      return (missingStoryRows || [])
        .filter((r: any) => isNotableInternational(r.match_key, r.home_team, r.away_team))
        .map((r: any) => r.match_key as string);
    });

    // Fan out via Queue (preferred) or direct workflow creation (fallback)
    let triggered = 0;
    let errors: string[] = [];

    if (this.env.MATCH_READY_QUEUE && missingStoryKeys.length > 0) {
      // Queue-based fan-out — publish in batches of 25 (queue batch limit)
      for (let i = 0; i < missingStoryKeys.length; i += 25) {
        const chunk = missingStoryKeys.slice(i, i + 25);
        try {
          await this.env.MATCH_READY_QUEUE.sendBatch(
            chunk.map(matchKey => ({
              body: { matchKey, date },
            }))
          );
          triggered += chunk.length;
          logger.info('discovery:queue_published', { count: chunk.length });
        } catch (err) {
          errors.push(`queue batch ${i}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    } else {
      // Fallback — direct workflow creation (no queue available)
      const runId = Date.now().toString(36);
      for (const mk of missingStoryKeys) {
        try {
          const safeId = `game-${mk.replace(/[^a-zA-Z0-9-]/g, '_')}-${runId}`;
          await this.env.GAME_WORKFLOW.create({
            id: safeId,
            params: { matchKey: mk },
          });
          triggered++;
        } catch (err) {
          if (errors.length < 3) {
            errors.push(`${mk}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }
    }

    if (errors.length > 0) {
      logger.error('game-trigger-errors', { errors });
    }
    logger.info(`Triggered ${triggered} game workflows from ${missingStoryKeys.length} matches missing stories`);

    await step.do('complete', async () => {
      await d1.completeImport(importId, `Matches: ${allMatches.length} (fd=${fdResult.matches.length}, espn=${espnResult.matches.length}), Games triggered: ${triggered}`);
      await logger.flush();
    });
  }
}
