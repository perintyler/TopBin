# Architecture Issues

## System Overview

Single Cloudflare Worker monolith serving API, static frontend, scheduled crons, and orchestrating 7 Cloudflare Workflows from one `wrangler.toml` deployment.

- **Runtime**: Cloudflare Workers (Hono framework)
- **Database**: Cloudflare D1 (SQLite)
- **Object Storage**: R2 (raw ETL archives + video)
- **Workflows**: Cloudflare Workflows (Durable Objects)
- **Frontend**: Svelte SPA via Workers Assets
- **AI**: Anthropic Claude (story generation)
- **Packages**: 16 internal workspace packages under `@topbin/*`

## What's Working Well

1. **Workflow-per-concern decomposition.** Discovery → N GameWorkflows → 3 StatsWorkflows fan-out is a natural fit for Cloudflare Workflows durability.
2. **Multi-source stats with priority resolution.** `shouldUpdateStat` / `stat_types.preferred_sources` handles conflicting data without hardcoding.
3. **R2 archival.** Every raw API response archived to `raw/{type}/{date}/{identifier}.json` for replay.
4. **Highlight queue waterfall.** Bucket-based feed (`<72h → <7d → all → least-watched`) is clean for small audience.

## Bugs (Fixed)

- **Highlight dedup broken**: `insertHighlights` used `ON CONFLICT(id) DO NOTHING` with always-unique IDs, so dedup never worked. Fixed to use `ON CONFLICT(source, video_url)`.
- **`upsertHighlights` insert/update counting unreliable**: Used time-based query to distinguish insert vs update. Fixed to use `changes()` from D1 metadata.
- **N+1 query patterns**: `insertMatches`, `insertHighlights`, `insertStats` all did one-at-a-time queries. Fixed to use D1 `batch()`.
- **Stats priority cache miss**: `shouldUpdateStat` queried `stat_types` table per-stat. Fixed to preload priorities once.

## Structural Concerns

### Monolith is load-bearing in too many ways

One Worker handles HTTP API, SPA serving, Google OAuth, cron scheduling, OG tag rendering, visit notifications, video proxying, AND is the entrypoint for 7 Workflow classes. `src/index.ts` re-exports all 7 workflow classes — the Worker's cold-start bundle includes all ETL code even for a `/api/feed/batch` request.

**Suggestion**: Split ETL workflows into a separate Worker. The API worker only needs workflow bindings, not implementations.

### D1 is a bottleneck you can't scale past

Every workflow, API request, and cron hits the same D1 database. During busy matchdays: 20 GameWorkflows polling every 30s, 60 stats workflows doing inserts, HighlightsCollector doing batch inserts, API serving JOINs across 4 tables. D1's single-writer model can't handle this at scale.

**Suggestion**: Add read replica strategy, query caching, or separate ETL writes from API reads.

### No separation between ETL and API data models

API routes query `highlights`, `matches`, `stories`, `match_stats` with raw SQL. ETL writes to the same tables. No view layer, no materialized read model, no cache. Column renames require simultaneous updates to ETL storage, API routes, queue package, and frontend.

### Package proliferation without clear boundaries

16 `@topbin/*` packages with tangled dependencies:
- `highlight-collector` duplicates `Match`/`Highlight` types from `etl/types/`
- `highlight-queue` knows about story formatting (parsing JSON)
- `stories` queries D1 directly, bypassing `D1Storage` abstraction
- `etl/` is not a package — just a directory imported by `src/index.ts`

### Two parallel highlight insert code paths

- `etl/storage/d1.ts` `insertHighlights()` — used by nothing (was broken)
- `@topbin/highlight-collector` `dedupInsertHighlights()` — used by HighlightsCollectorWorkflow
- `etl/storage/d1.ts` `upsertHighlights()` — used by YouTube RSS cron

Three insert paths for one table with different conflict strategies.

### Cron → Workflow indirection

Cron handler calls `runDiscoveryCron()` which just creates a DiscoveryWorkflow. The sequential `await` means if Discovery hangs, HighlightsCollector and YouTube RSS don't run. Workflow failures are silent from the cron's perspective.

### Stats workflows race on match events

ESPN, FotMob, and SofaScore stats workflows run in parallel. Both FotMob and SofaScore call `updateMatchStats()` which does a blind `UPDATE matches SET events = ?`. Last writer wins — no merge logic. Stats have priority resolution but events/statistics JSON blobs do not.

### Story generation has no quality gate

No validation that narrative is coherent, no token length check, no human review queue, no feedback loop from user interactions to story quality.

### Auth hardcoded to 5 emails

`ALLOWED_EMAILS` in `env.ts` requires code deploy to add users. Fine for friends-only, but it's a deployment concern rather than runtime.

### No pipeline observability

`etl_runs` table exists but nothing reads from it. No dashboard, no staleness alerts, no highlight freshness metrics, no story coverage monitoring.

## Evolution Path

1. **Short-term** (done): Fix highlight dedup, batch D1 operations, add `/api/etl/status` endpoint
2. **Medium-term**: Extract ETL workflows to separate Worker, add read-model cache (KV or cached D1), merge highlight insert paths
3. **Long-term**: Move to Hyperdrive + external Postgres, add content moderation for AI stories, consider event-driven architecture (Queues) instead of polling
