# Highlightly.net Integration Plan

## Overview

[Highlightly](https://highlightly.net/) is a real-time sports highlights aggregation API covering 950+ football leagues across 170+ countries. It aggregates highlight clips from sources like YouTube, Twitter/X, Reddit, ESPN, and others, providing structured metadata and embed URLs.

We are evaluating Highlightly as a replacement (or supplement) for ScoreBat, which has been returning a stale/empty feed with zero new highlights for an extended period (see `docs/scorebat-staleness.md`). ScoreBat's free API appears to be effectively dead, and we need a reliable highlight source to fill the gap.

## API Details

### Base URLs

| Platform | Base URL |
|----------|----------|
| Direct | `https://soccer.highlightly.net` |
| RapidAPI | `https://football-highlights-api.p.rapidapi.com` |

### Authentication

Authenticated via RapidAPI headers:

```
X-RapidAPI-Key: <your-api-key>
X-RapidAPI-Host: football-highlights-api.p.rapidapi.com
```

API key is obtained by subscribing to any tier on [RapidAPI](https://rapidapi.com/highlightly-api-highlightly-api-default/api/football-highlights-api) or directly on highlightly.net (which also supports crypto payments and offers up to 40% discount on paid plans).

### Key Endpoint

**GET `/football/highlights`**

Query parameters:
- `date` -- filter by date (ISO format)
- `timezone` -- timezone for date interpretation
- `leagueId` -- filter by specific league
- `countryCode` / `countryName` -- filter by country
- `limit` -- records per page (default 100)
- `offset` -- pagination offset (increment by 100)

### Response Format

Paginated JSON with a `data` array:

```json
{
  "pagination": {
    "totalCount": 250,
    "offset": 0,
    "limit": 100
  },
  "data": [
    {
      "id": 12345,
      "type": "VERIFIED",
      "title": "Manchester City vs Arsenal - Full Highlights",
      "description": "Premier League matchday 30 highlights",
      "url": "https://example.com/highlight/abc123",
      "embedUrl": "https://example.com/embed/abc123",
      "embeddable": true,
      "imgUrl": "https://example.com/thumb.jpg",
      "source": "youtube",
      "channel": "...",
      "match": {
        "homeTeam": {
          "id": 1,
          "name": "Manchester City",
          "displayName": "Man City",
          "abbreviation": "MCI",
          "logo": "https://..."
        },
        "awayTeam": {
          "id": 2,
          "name": "Arsenal",
          "displayName": "Arsenal",
          "abbreviation": "ARS",
          "logo": "https://..."
        },
        "league": { ... },
        "country": { "code": "GB", "name": "England" },
        "date": "2026-03-25T20:00:00Z"
      }
    }
  ]
}
```

### Geo-Restrictions

Each highlight has a `state` property defining geo-restriction rules. The API provides a dedicated geo-restrictions endpoint to check availability per region. Showing geo-restricted highlights degrades user experience, so we should filter or provide fallbacks (similar to our existing `video_embed_fallback` pattern).

## Free Tier Limits

Highlightly offers a **BASIC (free)** tier on RapidAPI:

- **Rate limit**: Likely ~500 requests/month on the RapidAPI free tier (exact number needs confirmation at signup -- the user mentioned 100/day which may be accurate for the Highlightly-specific plan)
- **League restrictions**: All sports available, but certain "premium" leagues may be excluded (e.g., in basketball the NBA is excluded from free tier; need to verify which football leagues are premium-only)
- **Endpoint restrictions**: Some endpoints (odds, predictions) are not available on the free plan; highlights endpoint appears to be available
- **Pagination**: 100 records per request; multiple pages may consume multiple requests

**Action needed**: Sign up for the free tier and confirm exact request limits and which football leagues are accessible.

## Data Mapping

Mapping from Highlightly response fields to our `Highlight` type:

| Highlight field | Highlightly source | Notes |
|---|---|---|
| `source` | `'highlightly'` | Literal string for our source tracking |
| `title` | `data[].title` | Direct mapping |
| `home_team` | `data[].match.homeTeam.name` | Nested under match object |
| `away_team` | `data[].match.awayTeam.name` | Nested under match object |
| `home_score` | TBD | Check if score is in match object |
| `away_score` | TBD | Check if score is in match object |
| `video_url` | `data[].url` | Direct link to highlight video |
| `video_embed` | Build from `data[].embedUrl` | Only if `embeddable === true` |
| `video_embed_fallback` | `data[].url` | Fall back to direct link |
| `thumbnail_url` | `data[].imgUrl` | Direct mapping |
| `match_key` | Computed via `matchIdFromHighlight()` | Same pattern as ScoreBat |
| `published_at` | `data[].match.date` or highlight timestamp | Use whichever is the publish time |
| `league` | `data[].match.league.name` | Nested under match |
| `league_code` | Computed via `resolveCompetitionCode()` | Same pattern as ScoreBat |
| `youtube_id` | Parse from `url`/`embedUrl` if source is YouTube | For stable upsert key |
| `content_type` | `'highlight'` | Default; could check `data[].type` |

Key differences from ScoreBat:
- Team data is nested under `match.homeTeam` / `match.awayTeam` instead of `side1` / `side2`
- Embed URL is provided directly (no need to resolve ScoreBat wrapper embeds)
- Source aggregation metadata (`source`, `channel`) tells us where the video lives (YouTube, Twitter, etc.)
- Structured league/country data instead of a flat competition string

## Implementation Steps

1. **Sign up for Highlightly free tier** on RapidAPI, get API key
2. **Spike: Test the `/football/highlights` endpoint** manually (curl/Postman) to confirm:
   - Exact response shape matches documentation
   - Which leagues return highlights on free tier
   - Whether our target leagues (ASL, BSA, JJL, LMX, SAPL) return data
   - Geo-restriction behavior for our Cloudflare Worker region
3. **Create `HighlightlyExtractor`** in `packages/highlight-collector/src/extractors/highlightly.ts`
   - Implement `HighlightExtractor` interface
   - Map response to `Highlight[]`
   - Handle pagination (fetch multiple pages if needed, within rate limits)
   - Filter out geo-restricted highlights or mark them
   - Parse YouTube IDs from `url`/`embedUrl` for `youtube_id` field
4. **Store API key as secret** in Cloudflare Worker environment (`HIGHLIGHTLY_API_KEY`)
5. **Wire into `collectHighlights()`** in `packages/highlight-collector/src/index.ts`
   - Add to the `Promise.all` alongside Reddit, ScoreBat, Twitter
   - Add appropriate timeout (30s like other extractors)
   - Add to `sources` tracking
6. **Export from package** in `index.ts`
7. **Consider deprecating ScoreBat** -- if Highlightly proves reliable, remove ScorebatExtractor or keep as dormant fallback
8. **Monitor** via Sentry + Discord alerts for failures and coverage gaps

## Estimated Coverage

Highlightly claims 950+ football leagues. Our currently-missing leagues:

| Code | League | Likely covered? |
|------|--------|----------------|
| ASL | Argentine Primera Division | Likely yes (major South American league) |
| BSA | Brazilian Serie A | Likely yes (major South American league) |
| JJL | J1 League (Japan) | Possible (large league, but may be premium) |
| LMX | Liga MX (Mexico) | Likely yes (major North American league) |
| SAPL | Saudi Pro League | Possible (growing league with global interest) |

All five are well-known leagues that a 950+ league API would likely cover. However, "covered" means match data exists -- highlight *availability* depends on whether clips are aggregated for those leagues. This must be verified empirically by querying the API.

## Risks

1. **Rate limits**: Free tier may be too restrictive for our cron schedule (every 15-30 min). If highlights endpoint returns 100 per page and we need multiple pages, we could burn through daily limits quickly. Mitigation: start with a single page per run, cache results.

2. **Premium league lockout**: Key leagues might be premium-only on the free tier. We won't know until we test. If our target leagues are locked, the free tier has limited value.

3. **API stability**: Highlightly is a smaller provider compared to ScoreBat (which was also small and is now effectively dead). Risk of the same fate. Mitigation: keep multiple extractors active.

4. **Geo-restrictions on highlights**: Even if the API returns highlights, the underlying videos may be geo-restricted. We already handle this pattern with `video_embed_fallback`, but it adds complexity.

5. **RapidAPI dependency**: API is proxied through RapidAPI, adding a dependency and potential latency. If RapidAPI has issues, our extractor fails.

6. **Highlight freshness**: Full game recaps can take 1-48 hours to appear. If we need near-real-time highlights, Highlightly may lag behind Twitter/Reddit sources.

7. **Embed reliability**: The `embedUrl` field may point to third-party players that change or break. Need to validate embed URLs work in our frontend iframe setup.

## Decision

**Recommendation: Proceed with a low-cost spike.**

The risk is low (free tier, no code commitment yet) and the potential upside is high (structured highlight data with team/league metadata that maps cleanly to our `Highlight` type, unlike the messy parsing needed for Reddit/Twitter).

### Immediate next steps

1. **Sign up** for the Highlightly Football Highlights API on RapidAPI (free BASIC tier)
2. **Test with curl**: `GET /football/highlights?date=2026-03-25` with the API key to see real response shape and data
3. **Verify league coverage**: Query with `countryCode=AR`, `countryCode=BR`, `countryCode=JP`, `countryCode=MX`, `countryCode=SA` to check our target leagues
4. **Check rate limits**: Confirm exact daily/monthly request caps on the free tier
5. **If viable**: Build the extractor (estimated 2-3 hours, following the ScoreBat pattern closely)
6. **If not viable on free tier**: Evaluate the cheapest paid plan vs. alternative sources
