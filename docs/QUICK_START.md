# Footlama ETL - Quick Start

## Prerequisites

```bash
# Install wrangler if you haven't already
npm install -g wrangler

# Login to Cloudflare
wrangler login
```

## Setup Commands (Run in Order)

### 1. Create R2 Bucket

```bash
wrangler r2 bucket create footlama-etl-raw-data
```

### 2. Apply Database Migration

```bash
# Test migration locally first
wrangler d1 migrations apply footlama --local

# If successful, apply to production
wrangler d1 migrations apply footlama
```

### 3. Seed Stat Types

```bash
wrangler d1 execute footlama --file=db/seed-stat-types.sql
```

### 4. Deploy Worker

```bash
wrangler deploy
```

## Testing

### Manual Trigger

Trigger ETL manually via the API (requires authentication):

```bash
# From your browser console (when logged in to topbin.live):
fetch('/api/trigger-etl', { method: 'POST' })
  .then(r => r.json())
  .then(console.log);
```

### Watch Logs

```bash
wrangler tail
```

### Check Database

```bash
# View ETL runs
wrangler d1 execute footlama --command "SELECT * FROM etl_runs ORDER BY started_at DESC LIMIT 5"

# View stat types
wrangler d1 execute footlama --command "SELECT stat_type, display_name, preferred_sources FROM stat_types"

# View match stats (after ETL runs)
wrangler d1 execute footlama --command "SELECT * FROM match_stats LIMIT 10"
```

### Check R2 Archive

```bash
# List raw data files
wrangler r2 object list footlama-etl-raw-data

# View a specific file
wrangler r2 object get footlama-etl-raw-data raw/stats/fbref/2026-03-10/example.json
```

## Production Deployment

### Current State

The ETL workflow is configured to run automatically on the 12-hour cron schedule (`0 */12 * * *`). After running the setup commands and deploying, the cron will trigger ETL workflows automatically.

### Monitoring

Watch the first few scheduled runs:

```bash
# Watch logs
wrangler tail

# Check workflow status
wrangler d1 execute footlama --command "SELECT * FROM etl_runs WHERE status = 'failed' ORDER BY started_at DESC LIMIT 10"
```

## Data Source Integration

The workflows are ready but need data extraction implemented. Add your extraction logic to:

- `etl/workflows/etl-workflow.ts` - Match and highlight extraction
- `etl/workflows/stats/fbref-stats.ts` - FBref scraping
- `etl/workflows/stats/sofascore-stats.ts` - Sofascore API
- `etl/workflows/stats/espn-stats.ts` - ESPN API
- `etl/workflows/stats/fotmob-stats.ts` - Fotmob API

Look for `// TODO:` comments in each file.

## Troubleshooting

### "Workflow not configured" error

Make sure you deployed after updating `wrangler.toml`:
```bash
wrangler deploy
```

### Database tables don't exist

Run the migration:
```bash
wrangler d1 migrations apply footlama
```

### R2 bucket not found

Create it:
```bash
wrangler r2 bucket create footlama-etl-raw-data
```

### No stat types in database

Seed them:
```bash
wrangler d1 execute footlama --file=db/seed-stat-types.sql
```

## Next Steps

1. **Implement extractors** - Add data extraction logic to workflow files
2. **Test thoroughly** - Run manual triggers and verify data quality
3. **Monitor production** - Watch cron runs and check for errors
4. **Optimize** - Tune performance and add error handling

See `ETL_SETUP.md` for detailed documentation.
