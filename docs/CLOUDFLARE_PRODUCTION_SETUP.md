# 🚀 Story Generation for Cloudflare Production

## Architecture for Cloudflare Workers + D1

Your current setup uses Cloudflare Workers with D1 database. Here's how to make story generation production-ready:

```
┌──────────────────────────────────────────────────────────┐
│           Main Worker (worker.ts)                         │
│  • Handles user requests                                 │
│  • Serves frontend from R2                               │
│  • Enqueues story generation jobs                        │
└────────────────┬─────────────────────────────────────────┘
                 │
                 │ Sends to Queue
                 ▼
┌──────────────────────────────────────────────────────────┐
│         Cloudflare Queue                                  │
│  • Batches story generation requests                     │
│  • Rate limiting & retry logic                           │
└────────────────┬─────────────────────────────────────────┘
                 │
                 │ Triggers
                 ▼
┌──────────────────────────────────────────────────────────┐
│      Story Worker (story-worker.ts)                      │
│  • Consumer of queue                                      │
│  • Calls Anthropic API via AI Gateway                   │
│  • Writes stories to D1                                  │
└────────────────┬─────────────────────────────────────────┘
                 │
                 ▼
┌──────────────────────────────────────────────────────────┐
│              D1 Database                                  │
│  • stories table (already created)                       │
│  • highlights, matches tables                            │
└──────────────────────────────────────────────────────────┘
```

## 🏗️ Implementation Strategy

### **Option 1: Queue-Based (Recommended for Production)**

**Pros:**
- ✅ Automatic retries on failure
- ✅ Rate limiting built-in
- ✅ Scales automatically
- ✅ Non-blocking for users
- ✅ Batch processing efficiency

**Cons:**
- Requires Cloudflare Workers Paid plan ($5/month)
- Slightly more complex setup

### **Option 2: Scheduled Worker (Simple)**

**Pros:**
- ✅ Works on free tier
- ✅ Simple cron-based execution
- ✅ Easy to set up

**Cons:**
- No retry logic
- Fixed schedule (not on-demand)
- May hit rate limits

### **Option 3: Durable Objects (Advanced)**

**Pros:**
- ✅ Stateful processing
- ✅ Complex workflows
- ✅ Real-time coordination

**Cons:**
- Most complex
- Overkill for this use case

## 📋 Recommended: Queue-Based Implementation

### Step 1: Update `wrangler.toml`

```toml
name = "footlama"
main = "worker.ts"
compatibility_date = "2025-01-01"
# account_id: set CLOUDFLARE_ACCOUNT_ID env var

# Main D1 Database
[[d1_databases]]
binding = "DB"
database_name = "footlama"
database_id = "<your-d1-database-id>"

# R2 Assets
[[r2_buckets]]
binding = "ASSETS"
bucket_name = "footlama-assets"

# Story Generation Queue
[[queues.producers]]
queue = "story-generation-queue"
binding = "STORY_QUEUE"

[[queues.consumers]]
queue = "story-generation-queue"
max_batch_size = 10
max_batch_timeout = 30
max_retries = 3
dead_letter_queue = "story-generation-dlq"

# AI Gateway for Anthropic API (caching + rate limiting)
[ai]
binding = "AI"

# Environment Variables
[vars]
ANTHROPIC_MODEL = "claude-haiku-4-5-20251001"

# Secrets (set via wrangler secret put)
# ANTHROPIC_API_KEY
```

### Step 2: Create Story Worker (`story-worker.ts`)

```typescript
interface Env {
  DB: D1Database;
  ANTHROPIC_API_KEY: string;
  ANTHROPIC_MODEL?: string;
}

interface StoryJob {
  highlightId: string;
  matchKey?: string;
  homeTeam: string;
  awayTeam: string;
  homeScore?: number;
  awayScore?: number;
  league: string;
  matchDate?: string;
}

interface MatchData {
  events?: string;
  statistics?: string;
}

export default {
  async queue(batch: MessageBatch<StoryJob>, env: Env): Promise<void> {
    console.log(`[story-worker] Processing batch of ${batch.messages.length} jobs`);

    for (const message of batch.messages) {
      try {
        await generateStory(message.body, env);
        message.ack();
      } catch (error) {
        console.error(`[story-worker] Error processing ${message.body.highlightId}:`, error);
        message.retry();
      }
    }
  },
};

async function generateStory(job: StoryJob, env: Env): Promise<void> {
  const { highlightId, matchKey, homeTeam, awayTeam, homeScore, awayScore, league, matchDate } = job;

  console.log(`[story-worker] Generating story for ${homeTeam} vs ${awayTeam}`);

  // Check if story already exists
  const existing = await env.DB.prepare(
    'SELECT id FROM stories WHERE highlight_id = ?'
  ).bind(highlightId).first();

  if (existing) {
    console.log(`[story-worker] Story already exists for ${highlightId}, skipping`);
    return;
  }

  // Fetch match data if available
  let matchData: MatchData | null = null;
  if (matchKey) {
    matchData = await env.DB.prepare(
      'SELECT events, statistics FROM matches WHERE match_key = ?'
    ).bind(matchKey).first<MatchData>();
  }

  // Build context for AI
  const context = buildContext(job, matchData);

  // Generate narrative using Anthropic API
  const narrative = await generateNarrative(context, env);

  // Extract key moments and player highlights
  const keyMoments = extractKeyMoments(matchData);
  const playerHighlights = extractPlayerHighlights(matchData);

  // Save to D1
  const storyId = crypto.randomUUID();
  await env.DB.prepare(`
    INSERT INTO stories (
      id, highlight_id, match_key, narrative, key_moments, player_highlights,
      news_articles, match_events, match_statistics, generated_at, model,
      tokens_input, tokens_output
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?, ?)
  `).bind(
    storyId,
    highlightId,
    matchKey ?? null,
    narrative.text,
    keyMoments ? JSON.stringify(keyMoments) : null,
    playerHighlights ? JSON.stringify(playerHighlights) : null,
    '[]', // news_articles (placeholder)
    matchData?.events ?? null,
    matchData?.statistics ?? null,
    env.ANTHROPIC_MODEL ?? 'claude-haiku-4-5-20251001',
    narrative.tokensInput,
    narrative.tokensOutput
  ).run();

  console.log(`[story-worker] Story generated for ${highlightId}: ${narrative.tokensOutput} tokens`);
}

function buildContext(job: StoryJob, matchData: MatchData | null): string {
  const { homeTeam, awayTeam, homeScore, awayScore, league, matchDate } = job;

  let prompt = `Write a compelling match narrative for:\n\n`;
  prompt += `Match: ${homeTeam} ${homeScore !== undefined ? homeScore : '?'}-${awayScore !== undefined ? awayScore : '?'} ${awayTeam}\n`;
  prompt += `Competition: ${league}\n`;
  if (matchDate) {
    prompt += `Date: ${new Date(matchDate).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}\n`;
  }
  prompt += `\n`;

  // Add match events
  if (matchData?.events) {
    try {
      const events = JSON.parse(matchData.events);
      if (Array.isArray(events) && events.length > 0) {
        prompt += `Key Events:\n`;
        for (const event of events) {
          const time = event.extraMinute ? `${event.minute}+${event.extraMinute}'` : `${event.minute}'`;
          if (event.type === 'goal') {
            prompt += `  ${time} - ⚽ GOAL - ${event.player} (${event.team})`;
            if (event.assist) prompt += ` (assist: ${event.assist})`;
            prompt += `\n`;
          } else if (event.type === 'card') {
            const cardType = event.detail?.includes('Red') ? '🟥' : '🟨';
            prompt += `  ${time} - ${cardType} ${event.detail} - ${event.player} (${event.team})\n`;
          }
        }
        prompt += `\n`;
      }
    } catch {}
  }

  // Add match statistics
  if (matchData?.statistics) {
    try {
      const stats = JSON.parse(matchData.statistics);
      prompt += `Match Statistics:\n`;
      if (stats.possession) prompt += `  Possession: ${homeTeam} ${stats.possession.home} - ${stats.possession.away} ${awayTeam}\n`;
      if (stats.shotsTotal) prompt += `  Shots: ${homeTeam} ${stats.shotsTotal.home} - ${stats.shotsTotal.away} ${awayTeam}\n`;
      if (stats.shotsOnGoal) prompt += `  Shots on Target: ${homeTeam} ${stats.shotsOnGoal.home} - ${stats.shotsOnGoal.away} ${awayTeam}\n`;
      if (stats.xG) prompt += `  xG: ${homeTeam} ${stats.xG.home.toFixed(2)} - ${stats.xG.away.toFixed(2)} ${awayTeam}\n`;
      prompt += `\n`;
    } catch {}
  }

  prompt += `Generate an engaging narrative (200-300 words) that tells the story of this match.`;

  return prompt;
}

async function generateNarrative(
  prompt: string,
  env: Env
): Promise<{ text: string; tokensInput: number; tokensOutput: number }> {
  const systemPrompt = `You are an expert football (soccer) storyteller and sports journalist.

Your narratives should:
- Be engaging and atmospheric, bringing the match to life
- Focus on the story arc: build-up, key moments, and resolution
- Highlight pivotal events that changed the game
- Mention standout performances and tactical insights
- Use vivid, descriptive language while remaining accurate
- Be approximately 200-300 words in length
- Write in a journalistic style similar to The Athletic, BBC Sport, or The Guardian

Avoid:
- Generic clichés or overused phrases
- Excessive superlatives without substance
- Speculation beyond what the facts support`;

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: env.ANTHROPIC_MODEL ?? 'claude-haiku-4-5-20251001',
      max_tokens: 600,
      system: systemPrompt,
      messages: [{
        role: 'user',
        content: prompt,
      }],
    }),
  });

  if (!response.ok) {
    throw new Error(`Anthropic API error: ${response.status} ${await response.text()}`);
  }

  const data = await response.json<{
    content: Array<{ type: string; text: string }>;
    usage: { input_tokens: number; output_tokens: number };
  }>();

  const text = data.content.find(block => block.type === 'text')?.text ?? '';

  return {
    text: text.trim(),
    tokensInput: data.usage.input_tokens,
    tokensOutput: data.usage.output_tokens,
  };
}

function extractKeyMoments(matchData: MatchData | null): string[] | null {
  if (!matchData?.events) return null;

  try {
    const events = JSON.parse(matchData.events);
    if (!Array.isArray(events)) return null;

    const moments: string[] = [];

    // All goals
    for (const event of events) {
      if (event.type === 'goal') {
        const time = event.extraMinute ? `${event.minute}+${event.extraMinute}'` : `${event.minute}'`;
        moments.push(`${time}: ${event.player} scores for ${event.team}`);
      }
    }

    // Red cards
    for (const event of events) {
      if (event.type === 'card' && event.detail?.includes('Red')) {
        const time = event.extraMinute ? `${event.minute}+${event.extraMinute}'` : `${event.minute}'`;
        moments.push(`${time}: ${event.player} sent off (${event.team})`);
      }
    }

    return moments.length > 0 ? moments : null;
  } catch {
    return null;
  }
}

function extractPlayerHighlights(matchData: MatchData | null): Array<{ player: string; moment: string }> | null {
  if (!matchData?.events) return null;

  try {
    const events = JSON.parse(matchData.events);
    if (!Array.isArray(events)) return null;

    const highlights: Array<{ player: string; moment: string }> = [];
    const goalScorers = new Map<string, number>();
    const assisters = new Map<string, number>();

    for (const event of events) {
      if (event.type === 'goal') {
        goalScorers.set(event.player, (goalScorers.get(event.player) ?? 0) + 1);
        if (event.assist) {
          assisters.set(event.assist, (assisters.get(event.assist) ?? 0) + 1);
        }
      }
    }

    for (const [player, count] of goalScorers) {
      highlights.push({ player, moment: count === 1 ? 'Goal' : `${count} goals` });
    }

    for (const [player, count] of assisters) {
      highlights.push({ player, moment: count === 1 ? 'Assist' : `${count} assists` });
    }

    return highlights.length > 0 ? highlights : null;
  } catch {
    return null;
  }
}
```

### Step 3: Update Main Worker (`worker.ts`)

Add story generation endpoints to your existing worker:

```typescript
// Add to Env interface
interface Env {
  DB?: D1Database;
  ASSETS?: R2Bucket;
  STORY_QUEUE?: Queue<StoryJob>;
  SELFPING_API_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  SESSION_SECRET?: string;
}

interface StoryJob {
  highlightId: string;
  matchKey?: string;
  homeTeam: string;
  awayTeam: string;
  homeScore?: number;
  awayScore?: number;
  league: string;
  matchDate?: string;
}

// Add these new API routes (after line 598 in your current worker.ts)

// POST /api/generate-story
if (url.pathname === '/api/generate-story' && method === 'POST') {
  if (!authedUserId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  if (!env.STORY_QUEUE) return Response.json({ error: 'Story queue not configured' }, { status: 500 });

  const body = await request.json<{ highlightId: string }>();
  const highlight = await env.DB.prepare(
    'SELECT * FROM highlights WHERE id = ?'
  ).bind(body.highlightId).first();

  if (!highlight) {
    return Response.json({ error: 'Highlight not found' }, { status: 404 });
  }

  // Check if story already exists
  const existingStory = await env.DB.prepare(
    'SELECT id FROM stories WHERE highlight_id = ?'
  ).bind(body.highlightId).first();

  if (existingStory) {
    return Response.json({ error: 'Story already exists', storyId: existingStory.id });
  }

  // Enqueue job
  await env.STORY_QUEUE.send({
    highlightId: highlight.id as string,
    matchKey: highlight.match_key as string,
    homeTeam: highlight.home_team as string,
    awayTeam: highlight.away_team as string,
    homeScore: highlight.home_score as number,
    awayScore: highlight.away_score as number,
    league: highlight.league as string,
    matchDate: highlight.match_date as string,
  });

  return Response.json({ queued: true, highlightId: body.highlightId });
}

// POST /api/generate-stories-batch
if (url.pathname === '/api/generate-stories-batch' && method === 'POST') {
  if (!authedUserId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  if (!env.STORY_QUEUE) return Response.json({ error: 'Story queue not configured' }, { status: 500 });

  const limit = parseInt(url.searchParams.get('limit') ?? '10');

  // Get highlights without stories
  const { results } = await env.DB.prepare(`
    SELECT h.* FROM highlights h
    LEFT JOIN stories s ON h.id = s.highlight_id
    WHERE s.id IS NULL
      AND h.match_date >= date('now', '-30 days')
    ORDER BY h.published_at DESC
    LIMIT ?
  `).bind(limit).all();

  // Enqueue all
  const batch = await env.STORY_QUEUE.sendBatch(
    results.map(h => ({
      body: {
        highlightId: h.id as string,
        matchKey: h.match_key as string,
        homeTeam: h.home_team as string,
        awayTeam: h.away_team as string,
        homeScore: h.home_score as number,
        awayScore: h.away_score as number,
        league: h.league as string,
        matchDate: h.match_date as string,
      },
    }))
  );

  return Response.json({ queued: results.length });
}

// GET /api/highlights/:id/story
if (url.pathname.match(/^\/api\/highlights\/[^/]+\/story$/) && method === 'GET') {
  const id = url.pathname.split('/')[3];
  const story = await env.DB.prepare(
    'SELECT * FROM stories WHERE highlight_id = ?'
  ).bind(id).first();

  if (!story) {
    return Response.json({ error: 'Story not found' }, { status: 404 });
  }

  return Response.json(toCamel(story));
}

// GET /api/story-stats
if (url.pathname === '/api/story-stats' && method === 'GET') {
  const totalStories = await env.DB.prepare('SELECT COUNT(*) as count FROM stories').first<{ count: number }>();
  const avgTokens = await env.DB.prepare(`
    SELECT AVG(tokens_input) as avg_input, AVG(tokens_output) as avg_output FROM stories
  `).first<{ avg_input: number; avg_output: number }>();

  return Response.json({
    totalStories: totalStories?.count ?? 0,
    avgTokensInput: Math.round(avgTokens?.avg_input ?? 0),
    avgTokensOutput: Math.round(avgTokens?.avg_output ?? 0),
  });
}
```

### Step 4: Deploy

```bash
# 1. Create the queue
wrangler queues create story-generation-queue
wrangler queues create story-generation-dlq

# 2. Set secrets
wrangler secret put ANTHROPIC_API_KEY

# 3. Deploy story worker
wrangler deploy story-worker.ts --name footlama-story-worker

# 4. Deploy main worker
wrangler deploy worker.ts
```

## 💰 Cost Analysis for Cloudflare

### Cloudflare Costs

| Service | Free Tier | Paid Tier | Your Usage |
|---------|-----------|-----------|------------|
| **Workers** | 100k req/day | $5/mo + $0.50/M req | Main worker |
| **D1 Database** | 5M reads/day | $5/mo + usage | stories table |
| **Queues** | N/A | $5/mo + $0.40/M ops | Story generation |
| **R2 Storage** | 10GB storage | $0.015/GB | Frontend assets |

**Estimated Monthly Cost**: $10-15/month for Cloudflare infrastructure

### Anthropic API Costs

| Model | Per Story | 100/day | 3000/month |
|-------|-----------|---------|------------|
| **Haiku** | $0.007 | $0.70/day | **$21/mo** |
| **Sonnet** | $0.017 | $1.70/day | $51/mo |

**Total Monthly Cost**: ~$31-36/month (Cloudflare + Anthropic Haiku)

## 🎯 Alternative: Scheduled Worker (Free Tier)

If you want to stay on the free tier, use a scheduled worker instead:

### `story-cron-worker.ts`

```typescript
interface Env {
  DB: D1Database;
  ANTHROPIC_API_KEY: string;
  ANTHROPIC_MODEL?: string;
}

export default {
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    console.log('[story-cron] Running scheduled story generation');

    // Get 10 highlights without stories
    const { results } = await env.DB.prepare(`
      SELECT h.* FROM highlights h
      LEFT JOIN stories s ON h.id = s.highlight_id
      WHERE s.id IS NULL
        AND h.match_date >= date('now', '-30 days')
      ORDER BY h.published_at DESC
      LIMIT 10
    `).all();

    console.log(`[story-cron] Found ${results.length} highlights needing stories`);

    // Process sequentially with delays
    for (const highlight of results) {
      try {
        await generateStory({
          highlightId: highlight.id as string,
          matchKey: highlight.match_key as string,
          homeTeam: highlight.home_team as string,
          awayTeam: highlight.away_team as string,
          homeScore: highlight.home_score as number,
          awayScore: highlight.away_score as number,
          league: highlight.league as string,
          matchDate: highlight.match_date as string,
        }, env);

        // Small delay between API calls
        await new Promise(resolve => setTimeout(resolve, 1000));
      } catch (error) {
        console.error(`[story-cron] Error for ${highlight.id}:`, error);
      }
    }
  },
};

// (include generateStory, buildContext, generateNarrative functions from story-worker.ts)
```

### Schedule in `wrangler.toml`

```toml
[triggers]
crons = ["0 */6 * * *"]  # Every 6 hours
```

```bash
wrangler deploy story-cron-worker.ts --name footlama-story-cron
```

## 📊 Comparison

| Feature | Queue-Based | Scheduled Cron | Current (Node) |
|---------|-------------|----------------|----------------|
| **Cost** | $10-15/mo | Free | VPS cost |
| **Scalability** | Excellent | Limited | Manual |
| **Retry Logic** | Automatic | Manual | Manual |
| **On-Demand** | ✅ Yes | ❌ No | ✅ Yes |
| **Rate Limiting** | Built-in | Manual | Manual |
| **Complexity** | Medium | Low | High |

## 🚀 Recommended Path

1. **Start with Scheduled Cron** (Free)
   - Deploy `story-cron-worker.ts`
   - Runs every 6 hours
   - Generates 10 stories per run

2. **Upgrade to Queue** when needed
   - Move to paid plan ($5/mo)
   - Deploy `story-worker.ts`
   - Enable on-demand generation

## ✅ Next Steps

Want me to:
1. Create the complete `story-worker.ts` file?
2. Create the `story-cron-worker.ts` file?
3. Update your existing `worker.ts` with story endpoints?
4. Create deployment scripts?

Let me know which approach you prefer! 🎯
