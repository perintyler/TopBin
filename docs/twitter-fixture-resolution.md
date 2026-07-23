# Twitter Fixture Resolution Limitations

## Problem

When the Twitter collector ingests a highlight tweet, it needs to match it to a fixture (home team, away team, league, date). There are three tiers:

1. **Both teams known** — tweet mentions both teams explicitly. Resolved immediately.
2. **One team known** — tweet mentions one team. Resolved by finding that team's fixture on the tweet date.
3. **Both teams unknown** — tweet has no team mentions (e.g., "WHAT A GOAL" + video). Can only resolve if there is **exactly one fixture** in the inferred league on that date.

## The limitation

Tier 3 ("both-unknown") fails on busy matchdays. For example, a Saturday with 8 Premier League matches means any PL tweet without explicit team mentions cannot be resolved — the system can't guess which of the 8 matches it belongs to.

This is the most common failure mode. Most unmatched tweets come from big matchday Saturdays, which is also when the most content is posted.

## Current behavior

Code: `packages/highlight-collector/src/extractors/twitter.ts` (fixture resolution logic)

- If multiple fixtures exist for the league+date, the highlight is stored without match data
- These unmatched highlights are not served in the feed (no home/away team = filtered out)

## Potential improvements

- **Player name → team mapping**: Extract player names from tweet text and map to teams. Would require maintaining a player roster database.
- **Tweet reply context**: Check if the tweet is a reply to a team's official account.
- **Video frame analysis**: Use AI to identify team jerseys/logos in the video thumbnail. Expensive but accurate.
- **Manual resolution**: Admin UI to manually assign unmatched highlights to fixtures.

## Impact

Conservative estimate: 30-40% of Twitter highlights on multi-fixture matchdays go unmatched and are never served to users.
