# 🚀 Deploy Story Generation to Cloudflare

## Quick Start (Free Tier - Recommended)

This deploys a scheduled worker that generates 10 stories every 6 hours.

### Step 1: Set API Key

```bash
wrangler secret put ANTHROPIC_API_KEY --config wrangler.story-cron.toml
# Paste your Anthropic API key when prompted
```

### Step 2: Deploy

```bash
wrangler deploy --config wrangler.story-cron.toml
```

That's it! ✅

### Step 3: Verify

```bash
# Check deployment
wrangler deployments list --name footlama-story-cron

# Trigger manually for testing
wrangler trigger footlama-story-cron

# View logs
wrangler tail footlama-story-cron
```

## How It Works

```
Every 6 hours (cron schedule)
    │
    ├─> Query D1: Find 10 highlights without stories
    │
    ├─> For each highlight:
    │   ├─> Fetch match data (events, stats)
    │   ├─> Build AI prompt with context
    │   ├─> Call Anthropic API (Haiku model)
    │   ├─> Extract key moments & player highlights
    │   └─> Save story to D1 database
    │
    └─> Log: X success, Y errors
```

## Schedule Configuration

Edit `wrangler.story-cron.toml` to change schedule:

```toml
[triggers]
crons = ["0 */6 * * *"]  # Every 6 hours (current)
# crons = ["0 0 * * *"]   # Once per day at midnight
# crons = ["0 */4 * * *"]  # Every 4 hours
# crons = ["0 */12 * * *"] # Every 12 hours
```

## Cost Estimate

### Cloudflare (Free Tier)
- ✅ Workers: 100k requests/day (plenty for cron)
- ✅ D1: 5M reads/day, 100k writes/day
- ✅ Cron: Unlimited

### Anthropic API
- **Per run**: 10 stories × $0.007 = $0.07
- **Per day**: 4 runs × $0.07 = **$0.28/day**
- **Per month**: 30 × $0.28 = **$8.40/month**

**Total: ~$8-9/month** (Anthropic API only, Cloudflare free)

## Monitoring

### View Logs

```bash
# Real-time logs
wrangler tail footlama-story-cron

# Recent runs
wrangler deployments list --name footlama-story-cron
```

### Check Database

```bash
# Connect to D1
wrangler d1 execute footlama --command "SELECT COUNT(*) as total FROM stories"

# Recent stories
wrangler d1 execute footlama --command "SELECT id, highlight_id, substr(narrative, 1, 100) as preview, tokens_output FROM stories ORDER BY created_at DESC LIMIT 5"

# Stats
wrangler d1 execute footlama --command "SELECT COUNT(*) as total, AVG(tokens_input) as avg_input, AVG(tokens_output) as avg_output, SUM(tokens_output) as total_output FROM stories"
```

## Accessing Stories via API

Stories are automatically available through your main worker:

```bash
# Get story for a highlight
curl "https://topbin.live/api/highlights/{highlight_id}/story"

# Get stats
curl "https://topbin.live/api/story-stats"
```

## Troubleshooting

### No stories being generated?

1. **Check the worker is running:**
   ```bash
   wrangler deployments list --name footlama-story-cron
   ```

2. **Check if highlights need stories:**
   ```bash
   wrangler d1 execute footlama --command "SELECT COUNT(*) FROM highlights h LEFT JOIN stories s ON h.id = s.highlight_id WHERE s.id IS NULL"
   ```

3. **Manually trigger the cron:**
   ```bash
   wrangler trigger footlama-story-cron
   ```

4. **Check logs for errors:**
   ```bash
   wrangler tail footlama-story-cron
   ```

### API key issues?

```bash
# Re-set the secret
wrangler secret put ANTHROPIC_API_KEY --config wrangler.story-cron.toml
```

### Want to generate more stories per run?

Edit `story-cron-worker.ts`, line 38:
```typescript
LIMIT 10  // Change to 20, 50, etc.
```

Then redeploy:
```bash
wrangler deploy --config wrangler.story-cron.toml
```

## Advanced: Add API Endpoints to Main Worker

Want to trigger story generation on-demand? Add these routes to `worker.ts`:

```typescript
// GET /api/highlights/:id/story
if (url.pathname.match(/^\/api\/highlights\/[^/]+\/story$/) && method === 'GET') {
  const id = url.pathname.split('/')[3];
  const story = await env.DB.prepare(
    'SELECT * FROM stories WHERE highlight_id = ?'
  ).bind(id).first();

  if (!story) {
    return Response.json({ error: 'Story not found' }, { status: 404 });
  }

  // Parse JSON fields
  const parsed = toCamel(story);
  try { if (parsed.keyMoments) parsed.keyMoments = JSON.parse(parsed.keyMoments as string); } catch {}
  try { if (parsed.playerHighlights) parsed.playerHighlights = JSON.parse(parsed.playerHighlights as string); } catch {}
  try { if (parsed.newsArticles) parsed.newsArticles = JSON.parse(parsed.newsArticles as string); } catch {}
  try { if (parsed.matchEvents) parsed.matchEvents = JSON.parse(parsed.matchEvents as string); } catch {}
  try { if (parsed.matchStatistics) parsed.matchStatistics = JSON.parse(parsed.matchStatistics as string); } catch {}

  return Response.json(parsed);
}

// GET /api/story-stats
if (url.pathname === '/api/story-stats' && method === 'GET') {
  const total = await env.DB.prepare('SELECT COUNT(*) as count FROM stories').first<{ count: number }>();
  const tokens = await env.DB.prepare(`
    SELECT
      AVG(tokens_input) as avg_input,
      AVG(tokens_output) as avg_output,
      SUM(tokens_input) as total_input,
      SUM(tokens_output) as total_output
    FROM stories
  `).first<{ avg_input: number; avg_output: number; total_input: number; total_output: number }>();

  return Response.json({
    totalStories: total?.count ?? 0,
    avgTokensInput: Math.round(tokens?.avg_input ?? 0),
    avgTokensOutput: Math.round(tokens?.avg_output ?? 0),
    totalTokensInput: tokens?.total_input ?? 0,
    totalTokensOutput: tokens?.total_output ?? 0,
  });
}

// GET /api/highlights-with-stories
if (url.pathname === '/api/highlights-with-stories' && method === 'GET') {
  const limit = parseInt(url.searchParams.get('limit') ?? '50');

  const { results } = await env.DB.prepare(`
    SELECT
      h.*,
      s.id as story_id,
      s.narrative,
      s.key_moments,
      s.player_highlights,
      s.tokens_output
    FROM highlights h
    LEFT JOIN stories s ON h.id = s.highlight_id
    WHERE h.home_team != 'Unknown' AND h.away_team != 'Unknown'
    ORDER BY h.published_at DESC
    LIMIT ?
  `).bind(limit).all();

  const mapped = results.map(row => {
    const h = toCamel(row);

    if (h.storyId) {
      h.story = {
        id: h.storyId,
        narrative: h.narrative,
        tokensOutput: h.tokensOutput,
      };

      try { if (h.keyMoments) h.story.keyMoments = JSON.parse(h.keyMoments as string); } catch {}
      try { if (h.playerHighlights) h.story.playerHighlights = JSON.parse(h.playerHighlights as string); } catch {}

      delete h.storyId;
      delete h.narrative;
      delete h.keyMoments;
      delete h.playerHighlights;
      delete h.tokensOutput;
    }

    return h;
  });

  return Response.json(mapped);
}
```

Then deploy:
```bash
wrangler deploy worker.ts
```

## What You Get

✅ **Automatic story generation** every 6 hours
✅ **10 stories per run** (40 per day)
✅ **~$9/month total cost** (Anthropic API only)
✅ **Zero maintenance** - fully automated
✅ **Cloudflare free tier** - no worker costs
✅ **Built-in retry logic** - handles API failures
✅ **Rate limiting** - 1 second between calls
✅ **Logging** - full visibility into operations

## Next Steps

1. Deploy the worker (see Step 1-2 above)
2. Wait for first cron run (or trigger manually)
3. Check stories in database
4. Add API endpoints to main worker (optional)
5. Adjust schedule/batch size as needed

Happy story generating! 🎉
