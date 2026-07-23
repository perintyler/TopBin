# ETL Implementation Checklist

Use this checklist to track implementation progress.

## ✅ Core Infrastructure (COMPLETED)

- [x] Created `/etl` directory structure
- [x] Defined TypeScript types (match, event, stat, highlight, workflow)
- [x] Implemented R2 storage client (`etl/storage/r2.ts`)
- [x] Implemented D1 storage client with conflict resolution (`etl/storage/d1.ts`)
- [x] Created transform utilities (`etl/transform/stats.ts`)
- [x] Created database migration (`migrations/0001_add_etl_tables.sql`)
- [x] Created stat_types seed data (`db/seed-stat-types.sql`)
- [x] Implemented main ETL workflow (`etl/workflows/etl-workflow.ts`)
- [x] Implemented 4 stats workflows (FBref, Sofascore, ESPN, Fotmob)
- [x] Updated `wrangler.toml` with R2 and workflow bindings
- [x] Updated `worker.ts` with Env interface and workflow exports
- [x] Configured scheduled handler to trigger ETL workflow
- [x] Added manual ETL trigger endpoint (`POST /api/trigger-etl`)
- [x] Created documentation (ETL_SETUP.md, ETL_IMPLEMENTATION_SUMMARY.md, QUICK_START.md)

## ⏳ Deployment Steps (TODO)

- [ ] Create R2 bucket: `wrangler r2 bucket create footlama-etl-raw-data`
- [ ] Apply database migration: `wrangler d1 migrations apply footlama`
- [ ] Seed stat types: `wrangler d1 execute footlama --file=db/seed-stat-types.sql`
- [ ] Deploy worker: `wrangler deploy`
- [ ] Test manual trigger: `POST /api/trigger-etl`
- [ ] Verify R2 archival working
- [ ] Verify D1 data loading
- [ ] Check workflow tracking in `etl_runs` table

## ⏳ Data Source Integration (TODO)

- [ ] Implement match extraction in `etl/workflows/etl-workflow.ts`
- [ ] Implement highlight extraction (Reddit, YouTube, Twitter)
- [ ] Implement FBref stats scraping in `etl/workflows/stats/fbref-stats.ts`
- [ ] Implement Sofascore API in `etl/workflows/stats/sofascore-stats.ts`
- [ ] Implement ESPN stats API in `etl/workflows/stats/espn-stats.ts`
- [ ] Implement Fotmob API in `etl/workflows/stats/fotmob-stats.ts`

## ⏳ Testing & Validation (TODO)

- [ ] Test match extraction and transformation
- [ ] Test highlight extraction and matching
- [ ] Test stats extraction from all 4 sources
- [ ] Verify conflict resolution logic works correctly
- [ ] Verify legacy compatibility (matches.events, matches.statistics)
- [ ] Test error handling and retries
- [ ] Verify R2 archival structure matches spec
- [ ] Test workflow failure scenarios
- [ ] Performance test with production data volume

## ⏳ Production Deployment (TODO)

- [ ] Deploy to production: `wrangler deploy`
- [ ] Monitor first few cron runs
- [ ] Verify workflow execution
- [ ] Check error rates in `etl_runs` table
- [ ] Validate data quality

## ⏳ Future Enhancements (TODO - After Stable)

- [ ] Update frontend to read from normalized tables (`match_stats`, `match_events`)
- [ ] Stop writing to legacy `matches.events` and `matches.statistics` JSON columns
- [ ] Update API endpoints to serve from new schema
- [ ] Remove legacy compatibility code from D1Storage
- [ ] Add data quality validation rules
- [ ] Implement alerting for workflow failures
- [ ] Create metrics dashboard
- [ ] Add more stat types to seed data
- [ ] Implement historical data replay from R2
- [ ] Add retry policies per workflow
- [ ] Create admin UI for viewing ETL status
- [ ] Optimize workflow performance
- [ ] Add rate limiting between API calls

## Status Summary

- **Core Infrastructure**: ✅ 100% Complete
- **Deployment**: ⏳ 0% (Commands ready, not executed)
- **Data Integration**: ⏳ 0% (Scaffolding ready, needs implementation)
- **Testing**: ⏳ 0% (Can begin after integration)
- **Production**: ⏳ 0% (Waiting for testing completion)

## Current State

The ETL infrastructure is **fully implemented and ready for data source integration**. All type definitions, storage clients, transform utilities, and workflows are complete. The scheduled handler is configured to trigger ETL workflows on the 12-hour cron schedule.

## Quick Commands

```bash
# Deploy
wrangler r2 bucket create footlama-etl-raw-data
wrangler d1 migrations apply footlama
wrangler d1 execute footlama --file=db/seed-stat-types.sql
wrangler deploy

# Test
curl -X POST https://footlama.YOUR_SUBDOMAIN.workers.dev/api/trigger-etl

# Monitor
wrangler tail

# Check Status
wrangler d1 execute footlama --command "SELECT * FROM etl_runs ORDER BY started_at DESC LIMIT 5"
```

See `QUICK_START.md` for detailed testing instructions.
