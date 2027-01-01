# Short play feed operations

Run the smoke test from the repository root with Node 22 or later.

```sh
node scripts/qa-plays.mjs https://topbin.live 2
```

The script pages through the public queue and checks two share links per page, including initial, final and low-bitrate MP4 byte ranges. Use 16 to sample every card per batch. It stops at 20 pages or 300 exclusions. The reported median is for sampled Twitter MP4 files. A range test cannot confirm the clip shows the correct play.

## After a release

1. Build the app, then run `node app/test/mobile-feed.mjs` with Chrome and ffmpeg available. Test a small phone viewport, an interrupted swipe, a fast swipe, pause, unmute, rotation, backgrounding and a slow network. Repeat on physical iOS and Android devices when available.
2. Test first visits without signing in. Guest recommendations are stored per browser. Settings offers explicit favorites and a reset. Likes and watch history persist to the account only for signed-in viewers. A quick swipe can downrank a topic but should not mark it watched.
3. Check one unavailable share and an interrupted next page. Retry must make a network request. The last clip should offer replay. A league filter with no current clips should offer all leagues without overwriting saved filters.
4. Inspect the last scheduled highlights collector workflow, including load, trigger-cleaner and track. A manual run does not verify the cron. Axiom events include `plays:club-filter`, `plays:load`, `plays:coverage-low`, `plays:preview-failed`, `plays:cleanup-failed` and `plays:timeline-budget`. Inserted counts include other kinds of highlights. Count active plays separately.

## Coverage and quality

The collector measures a rolling seven-day window of finished games recorded by TopBin. The 80% threshold is an operational goal. Duplicate match keys or missing fixtures affect this number. Break coverage down by competition in D1.

```sql
SELECT m.competition_code, COUNT(DISTINCT m.match_key) AS fixtures,
       COUNT(DISTINCT h.match_key) AS covered, COUNT(h.id) AS plays
FROM matches m LEFT JOIN highlights h ON h.match_key = m.match_key
 AND h.content_type = 'play' AND h.video_dead = 0
WHERE m.status = 'FINISHED'
 AND julianday(m.utc_date) BETWEEN julianday('now','-7 days') AND julianday('now')
GROUP BY m.competition_code ORDER BY fixtures DESC;
```

Review a sample of accepted and rejected posts against actual match events, particularly after schedule changes. Check the action starts promptly, the scorer and scoreline agree, and multiple angles of the same event do not crowd the queue. A green thumbnail alone cannot establish this. Look for accounts returning old posts even when requests succeed. Add active club handles in config/twitter-accounts.yaml and packages/twitter/src/data/handles.ts, then run `node_modules/.bin/tsx scripts/gen-twitter-config.ts`. The provider's available renditions go in raw_json.playback. Preserve existing IDs and share aliases during backfills.

## Optional stories

Story generation is paused in workers/etl/wrangler.toml after credential failures. Provision a working TopBin-specific ANTHROPIC_API_KEY through the ETL worker secret store. Verify the credential with an authorized canary before enabling STORIES_ENABLED, deploying the ETL worker and checking one completed game. A rejected credential opens the shared story-auth-failed circuit for an hour. Match data and swipe playback are independent of that service.
