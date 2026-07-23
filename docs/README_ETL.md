# Footlama ETL Architecture

Clean, production-ready ETL system for the Footlama football stats platform.

## Overview

Modern ETL pipeline built on Cloudflare Workflows:
- **Durable execution** with automatic retries
- **Conflict resolution** for multi-source stats
- **Raw data archival** in R2 for debugging
- **Independent workflows** per stats source
- **Match-first approach** for targeted highlight searches

## Quick Start

```bash
# Setup
wrangler r2 bucket create footlama-etl-raw-data
wrangler d1 migrations apply footlama
wrangler d1 execute footlama --file=db/seed-stat-types.sql
wrangler deploy

# Test manually
curl -X POST https://footlama.YOUR_SUBDOMAIN.workers.dev/api/trigger-etl

# Monitor
wrangler tail
```

See `QUICK_START.md` for details.

## Architecture

```
Cron (12h) → EtlWorkflow → [Match Extraction → Highlight Extraction]
                         ↓
              [FBref, Sofascore, ESPN, Fotmob] Stats Workflows
                         ↓
              Conflict Resolution → D1 (ONE value per stat)
```

## Key Features

### Priority-Based Conflict Resolution

When multiple sources provide the same stat, we keep the highest-priority value:

```typescript
// stat_types.preferred_sources: ["sofascore", "fbref", "espn"]
// 1. FBref: possession = 0.62
// 2. Sofascore: possession = 0.61 (higher priority) → UPDATES to 0.61
// 3. ESPN: possession = 0.63 (lower priority) → SKIPPED
// Result: ONE value (0.61 from sofascore)
```

### Raw Data Archival

All API responses archived to R2 for replay and debugging:

```
footlama-etl-raw-data/
├── raw/matches/{date}/import-{id}.json
├── raw/highlights/{date}/chunk-{n}.json
└── raw/stats/{source}/{date}/{match_key}.json
```

### Independent Workflows

Each stats source runs in isolation:
- One failure doesn't block others
- Parallel execution
- Per-source retry policies

## Files

```
etl/
├── types/              # TypeScript definitions
├── storage/            # R2 + D1 clients
├── transform/          # Data normalization
├── extractors/         # Extractor interfaces
└── workflows/          # Cloudflare Workflows
    ├── etl-workflow.ts          # Main orchestrator
    └── stats/                   # 4 stats workflows

migrations/
└── 0001_add_etl_tables.sql     # Database schema

db/
└── seed-stat-types.sql          # Stat types + priorities
```

## Database Schema

**match_stats**: Normalized statistics (ONE value per stat)
```sql
UNIQUE(match_key, stat_type, team)
```

**stat_types**: Standardization rules + conflict resolution
```sql
preferred_sources: JSON array (first = highest priority)
```

**match_events**: Normalized match events

**etl_runs**: Workflow execution tracking

## Configuration

**wrangler.toml**:
- R2 bucket binding: `ETL_RAW_DATA`
- 5 workflow bindings (1 main + 4 stats)
- Cron: `0 */12 * * *`

**worker.ts**:
- Scheduled handler triggers ETL workflow
- Manual trigger endpoint: `POST /api/trigger-etl`
- Workflow exports

## Packages

```
packages/
├── clients/           # API clients
│   ├── espn/         # @topbin/espn - ESPN public API
│   ├── fotmob/       # @topbin/fotmob - FotMob API
│   └── sofascore/    # @topbin/sofascore - SofaScore API
├── scrapers/          # HTML scrapers
│   └── fbref/        # @topbin/fbref - FBref HTML parser
├── matching/          # @topbin/matching - Team name normalization & match IDs
└── youtube-rss/       # @topbin/youtube - YouTube RSS highlight discovery
```

## TODO

- **Fixture resolution for other extractors**: Currently only `TwitterExtractor` resolves partial highlights (one known team, unknown opponent) against the `Match[]` fixtures array. The same pattern would benefit `scorebat`, `youtube-rss`, and `reddit` extractors.
- **Content filtering for Twitter API pipeline**: The scraper uses `isHighlightTweet()` to reject non-match content (player montages, fan polls, promos). The API pipeline lacks this filter, resulting in high unknown rates. Adding it after `filterVideoTweets()` and before extraction would cut wasted LLM calls significantly.

## Documentation

- `QUICK_START.md` - Setup and testing guide
- `ETL_CHECKLIST.md` - Implementation progress tracker
- `docs/youtube-rss-scheduling.md` - YouTube RSS separate scheduling
