#!/usr/bin/env npx tsx
// Generates packages/highlight-collector/src/extractors/twitter-accounts.ts
// from config/twitter-accounts.yaml (the human-editable source of truth).

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

const yamlPath = resolve(repoRoot, 'config/twitter-accounts.yaml');
const outPath = resolve(repoRoot, 'packages/highlight-collector/src/extractors/twitter-accounts.ts');

const raw = readFileSync(yamlPath, 'utf-8');
const config = YAML.parse(raw);

const accounts = config.accounts.map((a: any) => ({
  handle: a.handle,
  category: a.category,
  enabled: a.enabled,
  ...(a.notes ? { notes: a.notes } : {}),
}));

const ts = `// Auto-generated from config/twitter-accounts.yaml — do not edit manually.
// Regenerate with: npx tsx scripts/gen-twitter-config.ts

import type { TwitterConfig } from '@topbin/twitter';

export const TWITTER_CONFIG: TwitterConfig = ${JSON.stringify({ accounts_per_run: config.accounts_per_run, accounts }, null, 2)};
`;

writeFileSync(outPath, ts);
console.log(`Wrote ${accounts.length} accounts to ${outPath}`);
