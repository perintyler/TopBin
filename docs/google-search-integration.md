# Google Search Integration for Highlight Discovery

## Idea

Use Google Custom Search API to find highlight videos on Reddit, Twitter, and other
platforms for matches that our current extractors miss. Google indexes these sites
in near real-time, making it a good fallback for filling coverage gaps.

## Why

Current extractors (Reddit scraping, Twitter timeline polling, YouTube RSS) miss
~50% of finished matches. The gap comes from:
- Reddit: 55% of highlights fail match_key matching (bad titles)
- Twitter: 71% have Unknown teams (poor extraction from tweet text)
- YouTube RSS: only 9 curated channels, no coverage for some leagues

Google search could target-search for specific missing matches instead of
broad polling, e.g. `site:reddit.com "Arsenal" "Wolves" highlights`.

## Google Custom Search API

- **Free tier**: 100 queries/day (no credit card required)
- **Paid**: $5 per 1,000 queries after free tier
- **Setup**: Create a Custom Search Engine at https://programmablesearchengine.google.com, get API key from Google Cloud Console
- **Endpoint**: `GET https://www.googleapis.com/customsearch/v1?key=KEY&cx=CX&q=QUERY`
- **Response**: JSON with title, link, snippet for each result

100 free queries/day is likely sufficient for ~20 missing matches/day with
2-3 searches each.

## Proposed Approach

1. After other extractors run, identify finished matches with zero highlights
2. For each missing match, search Google for:
   - `site:reddit.com "{home_team}" "{away_team}" highlights`
   - `site:twitter.com "{home_team}" "{away_team}" goal`
3. Parse results: extract Reddit post URLs, Twitter status URLs
4. Feed URLs into existing Reddit/Twitter extractors for video extraction
5. Run as a low-priority step in the highlights-collector workflow

## Search Query Templates

```
# Reddit highlights (r/soccer goal clips)
site:reddit.com/r/soccer "{home_team}" "{away_team}"

# Twitter goal clips
site:twitter.com "{home_team}" "{away_team}" goal OR highlight

# General video highlights
"{home_team}" vs "{away_team}" highlights site:streamable.com OR site:streamja.com
```

## Constraints

- Rate limit: 100/day free, batch carefully
- Results may include non-video content (match threads, discussions)
- Need to filter results by date (only last 48h)
- Google Custom Search `dateRestrict=d2` param limits to last 2 days
- Video extraction from result URLs still needed (Google gives page URLs, not video URLs)

## Not Doing Yet

Parked for now. Current extractors cover the top leagues adequately after
unblocking YouTube/ScoreBat/ESPN from the feed. Revisit if coverage gaps
remain significant after the current round of fixes ships.
