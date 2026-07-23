#!/usr/bin/env npx tsx
/**
 * Exports a diverse sample of prod D1 data to fixtures.json and uploads to R2.
 * Uses the Cloudflare REST API directly (not wrangler CLI).
 *
 * Strategy:
 *   - Pull real highlights stratified by source and age bucket
 *   - Generate synthetic highlights to fill gaps (fresh content, rare sources)
 *   - Target ~300 total highlights with balanced source/age/league distribution
 *
 * Reads CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, D1_DATABASE_ID from .env.
 *
 * Run with: pnpm fixtures:generate
 */

import { writeFileSync, unlinkSync, existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const OUT_FILE = resolve(ROOT, 'fixtures.json');

// ── Load .env ─────────────────────────────────────────────────────────────────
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
const DB_ID = env.D1_DATABASE_ID;

if (!ACCOUNT_ID || !API_TOKEN || !DB_ID) {
  console.error('Missing CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, or D1_DATABASE_ID in .env');
  process.exit(1);
}

// ── D1 REST API ───────────────────────────────────────────────────────────────
async function queryD1(sql: string, params: (string | number)[] = []): Promise<unknown[]> {
  const url = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/d1/database/${DB_ID}/query`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${API_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql, params }),
  });
  const json = await res.json() as any;
  if (!json.success) throw new Error(`D1 query failed: ${JSON.stringify(json.errors)}`);
  return json.result[0]?.results ?? [];
}

// ── R2 REST API ───────────────────────────────────────────────────────────────
async function uploadToR2(bucketName: string, key: string, body: string) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/r2/buckets/${bucketName}/objects/${encodeURIComponent(key)}`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Authorization': `Bearer ${API_TOKEN}`, 'Content-Type': 'application/json' },
    body,
  });
  if (!res.ok) throw new Error(`R2 upload failed (${res.status}): ${await res.text()}`);
}

// ── Real data queries ─────────────────────────────────────────────────────────
const BASE_WHERE = `
  h.home_team != 'Unknown' AND h.away_team != 'Unknown'
  AND h.match_key IS NOT NULL AND h.match_key != ''
  AND (h.video_embed IS NOT NULL OR h.video_url IS NOT NULL)
  AND h.video_dead = 0
  AND (h.duration_seconds IS NULL OR h.duration_seconds >= 3)
`;

const SELECT = `
  SELECT h.id, h.source, h.source_account, h.home_team, h.away_team, h.league_code,
         h.match_key, h.published_at, h.video_url, h.video_embed, h.video_dead,
         h.duration_seconds, h.uuid, h.match_slug
  FROM highlights h
  INNER JOIN matches m ON h.match_key = m.match_key
  INNER JOIN stories s ON m.match_key = s.match_key
`;

async function fetchSlice(source: string, ageDaysMin: number, ageDaysMax: number, limit: number): Promise<unknown[]> {
  return queryD1(`
    ${SELECT}
    WHERE ${BASE_WHERE}
      AND h.source = ?1
      AND julianday('now') - julianday(m.utc_date) >= ?2
      AND julianday('now') - julianday(m.utc_date) < ?3
    ORDER BY RANDOM()
    LIMIT ?4
  `, [source, ageDaysMin, ageDaysMax, limit]);
}

// ── Synthetic data generators ─────────────────────────────────────────────────
let syntheticSeq = 0;

const LEAGUES: { code: string; name: string }[] = [
  { code: 'PL', name: 'Premier League' },
  { code: 'PD', name: 'La Liga' },
  { code: 'BL1', name: 'Bundesliga' },
  { code: 'SA', name: 'Serie A' },
  { code: 'CL', name: 'Champions League' },
  { code: 'ELC', name: 'Championship' },
  { code: 'FL1', name: 'Ligue 1' },
  { code: 'PPL', name: 'Primeira Liga' },
  { code: 'MLS', name: 'MLS' },
];

const TEAMS: Record<string, string[]> = {
  PL: ['Arsenal', 'Liverpool', 'Manchester City', 'Chelsea', 'Tottenham', 'Manchester United', 'Newcastle', 'Aston Villa'],
  PD: ['Barcelona', 'Real Madrid', 'Atletico Madrid', 'Sevilla', 'Villarreal', 'Real Sociedad'],
  BL1: ['Bayern Munich', 'Borussia Dortmund', 'Bayer Leverkusen', 'RB Leipzig', 'Frankfurt', 'Stuttgart'],
  SA: ['Inter Milan', 'AC Milan', 'Juventus', 'Napoli', 'Roma', 'Lazio', 'Fiorentina'],
  CL: ['Real Madrid', 'Manchester City', 'Bayern Munich', 'PSG', 'Arsenal', 'Atletico Madrid'],
  ELC: ['Leeds United', 'Sheffield United', 'Sunderland', 'Burnley', 'Middlesbrough'],
  FL1: ['PSG', 'Marseille', 'Lyon', 'Monaco', 'Lille', 'Nice'],
  PPL: ['Benfica', 'Porto', 'Sporting CP', 'Braga', 'Guimaraes'],
  MLS: ['Inter Miami', 'LA Galaxy', 'LAFC', 'Seattle Sounders', 'New York City FC'],
};

const SOURCES = ['reddit', 'twitter', 'espn', 'youtube', 'scorebat', 'youtube-shorts'] as const;

const NARRATIVES = [
  'A tightly contested match that ended with a late winner.',
  'Both sides created chances but clinical finishing proved the difference.',
  'The home side dominated possession but struggled to convert.',
  'A high-tempo encounter with goals at both ends entertained the crowd.',
  'Defensive errors proved costly as the visitors snatched all three points.',
  'An inspired second-half display turned the match on its head.',
  'Set pieces were decisive in a hard-fought encounter.',
  'The away side sat deep and hit on the counter to devastating effect.',
  'A commanding performance from start to finish left no doubt about the result.',
  'Individual brilliance rather than team structure decided the outcome.',
];

function syntheticId(): string {
  return `syn-${String(++syntheticSeq).padStart(4, '0')}`;
}

function daysAgo(d: number): string {
  const dt = new Date('2026-04-16T12:00:00Z');
  dt.setDate(dt.getDate() - d);
  return dt.toISOString();
}

function makeSyntheticHighlight(opts: {
  source: string;
  leagueCode: string;
  daysOld: number;
  homeTeam: string;
  awayTeam: string;
}): { highlight: Record<string, unknown>; match: Record<string, unknown>; story: Record<string, unknown> } {
  const id = syntheticId();
  const { source, leagueCode, daysOld, homeTeam, awayTeam } = opts;
  const league = LEAGUES.find(l => l.code === leagueCode) ?? { code: leagueCode, name: leagueCode };
  const matchKey = `${leagueCode}:${homeTeam.toLowerCase().replace(/\s+/g, '-')}:${awayTeam.toLowerCase().replace(/\s+/g, '-')}:syn-${id}`;
  const publishedAt = daysAgo(daysOld);
  const homeScore = Math.floor(Math.random() * 4);
  const awayScore = Math.floor(Math.random() * 4);

  const highlight: Record<string, unknown> = {
    id,
    source,
    source_account: null,
    home_team: homeTeam,
    away_team: awayTeam,
    league_code: leagueCode,
    match_key: matchKey,
    published_at: publishedAt,
    video_url: `https://example.com/highlight-${id}.mp4`,
    video_embed: null,
    video_dead: 0,
    duration_seconds: 90 + Math.floor(Math.random() * 300),
    uuid: id,
    match_slug: `${homeTeam.toLowerCase().replace(/\s+/g, '-')}-${awayTeam.toLowerCase().replace(/\s+/g, '-')}-${id}`,
  };

  const match: Record<string, unknown> = {
    match_key: matchKey,
    home_team: homeTeam,
    away_team: awayTeam,
    home_score: homeScore,
    away_score: awayScore,
    competition: league.name,
    competition_code: leagueCode,
    matchday: String(Math.floor(Math.random() * 38) + 1),
    status: 'FINISHED',
    utc_date: publishedAt,
    events: JSON.stringify([
      { type: 'goal', minute: Math.floor(Math.random() * 90) + 1, team: 'home' },
    ]),
  };

  const story: Record<string, unknown> = {
    match_key: matchKey,
    narrative: NARRATIVES[syntheticSeq % NARRATIVES.length],
    key_moments: JSON.stringify([]),
    player_highlights: JSON.stringify([]),
  };

  return { highlight, match, story };
}

function generateSynthetics(count: number, source: string, leagueCode: string, daysOldMin: number, daysOldMax: number) {
  const teams = TEAMS[leagueCode] ?? TEAMS.PL;
  const results: ReturnType<typeof makeSyntheticHighlight>[] = [];
  for (let i = 0; i < count; i++) {
    const homeIdx = i % teams.length;
    const awayIdx = (i + 1 + Math.floor(i / teams.length)) % teams.length;
    const homeTeam = teams[homeIdx];
    const awayTeam = teams[awayIdx === homeIdx ? (awayIdx + 1) % teams.length : awayIdx];
    const daysOld = daysOldMin + Math.floor(Math.random() * (daysOldMax - daysOldMin + 1));
    results.push(makeSyntheticHighlight({ source, leagueCode, daysOld, homeTeam, awayTeam }));
  }
  return results;
}

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
  console.log('Fetching real highlights from prod D1 (stratified by source + age)…');

  // Fetch real data: ~15 per source × 4 age buckets (0-3d sparse, 3-7d, 7-14d, 14-30d)
  const realBatches = await Promise.all([
    // reddit — large pool, fetch across all age buckets
    fetchSlice('reddit',  0,  3,  10),
    fetchSlice('reddit',  3,  7,  20),
    fetchSlice('reddit',  7, 14,  20),
    fetchSlice('reddit', 14, 60,  20),
    // twitter
    fetchSlice('twitter',  0,  3,  10),
    fetchSlice('twitter',  3,  7,  15),
    fetchSlice('twitter',  7, 14,  15),
    fetchSlice('twitter', 14, 60,  15),
    // espn
    fetchSlice('espn',  3,  7,  15),
    fetchSlice('espn',  7, 14,  15),
    fetchSlice('espn', 14, 60,  15),
    // youtube
    fetchSlice('youtube',  3,  7,  12),
    fetchSlice('youtube',  7, 14,  12),
    fetchSlice('youtube', 14, 60,  12),
    // scorebat
    fetchSlice('scorebat',  3,  7,  10),
    fetchSlice('scorebat',  7, 14,  10),
    fetchSlice('scorebat', 14, 60,  10),
    // youtube-shorts (small pool)
    fetchSlice('youtube-shorts', 0, 60, 10),
  ]);

  // Deduplicate real highlights by id
  const realById = new Map<string, unknown>();
  for (const batch of realBatches) {
    for (const h of batch as any[]) {
      if (!realById.has(h.id)) realById.set(h.id, h);
    }
  }
  const realHighlights = [...realById.values()] as any[];
  console.log(`Real highlights: ${realHighlights.length}`);

  // Fetch matches + stories for real highlights (chunk to stay under D1's ?100 param limit)
  const realMatchKeys = [...new Set(realHighlights.map((h: any) => h.match_key).filter(Boolean))] as string[];

  async function queryInChunks(
    tmpl: (placeholders: string) => string,
    keys: string[],
    chunkSize = 90,
  ): Promise<unknown[]> {
    const rows: unknown[] = [];
    for (let i = 0; i < keys.length; i += chunkSize) {
      const chunk = keys.slice(i, i + chunkSize);
      const placeholders = chunk.map((_, j) => `?${j + 1}`).join(',');
      const chunkRows = await queryD1(tmpl(placeholders), chunk);
      rows.push(...chunkRows);
    }
    return rows;
  }

  const [realMatches, realStories] = await Promise.all([
    queryInChunks(
      p => `SELECT match_key, utc_date, competition, competition_code, events, status, matchday,
                   home_team, away_team, home_score, away_score
            FROM matches WHERE match_key IN (${p})`,
      realMatchKeys,
    ),
    queryInChunks(
      p => `SELECT match_key, narrative, key_moments, player_highlights
            FROM stories WHERE match_key IN (${p})`,
      realMatchKeys,
    ),
  ]);
  console.log(`Real matches: ${realMatches.length}, real stories: ${realStories.length}`);

  // ── Synthetic data to fill gaps ────────────────────────────────────────────
  console.log('Generating synthetic highlights to fill gaps…');

  const synRows: ReturnType<typeof makeSyntheticHighlight>[] = [
    // Fresh content (0-2d) across all sources — the most important gap
    ...generateSynthetics(8,  'reddit',        'PL',  0, 1),
    ...generateSynthetics(8,  'twitter',       'PD',  0, 1),
    ...generateSynthetics(6,  'espn',          'BL1', 0, 1),
    ...generateSynthetics(6,  'youtube',       'SA',  0, 1),
    ...generateSynthetics(6,  'scorebat',      'CL',  0, 1),
    ...generateSynthetics(4,  'youtube-shorts','PL',  0, 1),
    // Semi-fresh (1-3d) to flesh out the recency window
    ...generateSynthetics(8,  'reddit',  'CL',  1, 3),
    ...generateSynthetics(8,  'twitter', 'BL1', 1, 3),
    ...generateSynthetics(6,  'espn',    'PL',  1, 3),
    ...generateSynthetics(6,  'youtube', 'PD',  1, 3),
    ...generateSynthetics(6,  'scorebat','SA',  1, 3),
    // Older synthetic content spread across less-represented leagues
    ...generateSynthetics(8,  'reddit',  'FL1', 7,  14),
    ...generateSynthetics(8,  'twitter', 'PPL', 7,  14),
    ...generateSynthetics(6,  'espn',    'MLS', 7,  14),
    ...generateSynthetics(6,  'youtube', 'ELC', 14, 30),
    ...generateSynthetics(6,  'reddit',  'SA',  14, 30),
  ];

  const synHighlights = synRows.map(r => r.highlight);
  const synMatches    = synRows.map(r => r.match);
  const synStories    = synRows.map(r => r.story);
  console.log(`Synthetic highlights: ${synHighlights.length}`);

  // ── Combine ────────────────────────────────────────────────────────────────
  const allHighlights = [...realHighlights, ...synHighlights];
  const allMatches    = [...realMatches as any[], ...synMatches];
  const allStories    = [...realStories as any[], ...synStories];

  // Summary
  const srcCounts: Record<string, number> = {};
  for (const h of allHighlights as any[]) srcCounts[h.source] = (srcCounts[h.source] ?? 0) + 1;
  console.log(`\nTotal highlights: ${allHighlights.length}`);
  console.log('By source:', srcCounts);

  const now = new Date('2026-04-16').getTime();
  const ageBuckets = { '0-1d': 0, '1-3d': 0, '3-7d': 0, '7-14d': 0, '14d+': 0 };
  for (const h of allHighlights as any[]) {
    const days = (now - new Date(h.published_at).getTime()) / 86400000;
    if (days <= 1) ageBuckets['0-1d']++;
    else if (days <= 3) ageBuckets['1-3d']++;
    else if (days <= 7) ageBuckets['3-7d']++;
    else if (days <= 14) ageBuckets['7-14d']++;
    else ageBuckets['14d+']++;
  }
  console.log('By age:', ageBuckets);

  const fixture = {
    generated_at: new Date().toISOString(),
    highlights: allHighlights,
    matches: allMatches,
    stories: allStories,
  };

  const json = JSON.stringify(fixture, null, 2);
  writeFileSync(OUT_FILE, json);
  console.log(`\nWritten to ${OUT_FILE}`);

  console.log('Uploading to R2…');
  await uploadToR2('footlama-fixtures', 'highlight-queue/fixtures.json', json);
  console.log('Uploaded to R2: footlama-fixtures/highlight-queue/fixtures.json');

  if (existsSync(OUT_FILE)) unlinkSync(OUT_FILE);
  console.log('Done.');
}

main().catch(err => { console.error(err); process.exit(1); });
