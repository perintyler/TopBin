export interface YouTubeChannel {
  channelId: string;
  name: string;
  /** Competition codes this channel covers, e.g. ['PL', 'CL'] */
  leagues: string[];
  /** Higher = preferred when multiple channels have the same match */
  priority: number;
}

// Channel IDs verified 2026-03-10 via YouTube page scraping + RSS feed validation.
// RSS feed URL: https://www.youtube.com/feeds/videos.xml?channel_id=CHANNEL_ID
//
// ⚠ 2026-03-18: YouTube RSS feeds are 404/500ing across ALL channels.
// Google's PubSubHubbub docs still list the endpoint as supported, and
// different YouTube server IPs return different errors — likely a
// YouTube-side outage, not a permanent deprecation. Monitor and remove
// this warning when feeds recover.
export const CHANNELS: YouTubeChannel[] = [
  // Official league channels (verified RSS feeds with highlight content)
  { channelId: 'UCG5qGWdu8nIRZqJ_GgDwQ-w', name: 'Premier League', leagues: ['PL'], priority: 10 },
  { channelId: 'UC6UL29enLNe4mqwTfAyeNuw', name: 'Bundesliga', leagues: ['BL1'], priority: 10 },
  { channelId: 'UCBJeMCIeLQos7wacox4hmLQ', name: 'Serie A', leagues: ['SA'], priority: 10 },
  { channelId: 'UCSZbXT5TLLW_i-5W8FZpFsg', name: 'MLS', leagues: ['MLS'], priority: 10 },

  // Broadcaster channels (verified highlight content in RSS)
  { channelId: 'UCZ7wY7MRDSygp63HIEfdQZA', name: 'Sky Sports Football', leagues: ['PL', 'ELC'], priority: 9 },
  { channelId: 'UCqZQlzSHbVJrwrn5XvzrzcA', name: 'NBC Sports', leagues: ['PL'], priority: 7 },
  { channelId: 'UClhp9g6TPiqCTOlcw0ROfNg', name: 'TNT Sports', leagues: ['PL', 'CL', 'EL'], priority: 7 },

  // Channels with RSS feeds but fewer highlights (still useful)
  { channelId: 'UCQsH5XtIc9hONE1BQjucM0g', name: 'Ligue 1', leagues: ['FL1'], priority: 8 },
  { channelId: 'UC6c1z7bA__85CIWZ_jpCK-Q', name: 'ESPN FC', leagues: ['PL', 'PD', 'BL1', 'SA', 'CL', 'MLS'], priority: 5 },

  // Note: These channels had empty/no-highlight RSS feeds as of 2026-03-10.
  // Re-check periodically — they may start posting highlights.
  // LaLiga EN:          UChWqGs7e6ayT8Q7IDF0gvmQ (0 entries)
  // Champions League:   UCLcSuj4B8YyUVJdVDeozFQg (0 entries)
  // beIN Sports:        UCJUCcJUeh0Cz2xyKwkw5Q1w (no highlights in feed)
  // Sky Sports PL:      UCrGWHOXvTJqE9XSExzELHJw (only 3 entries, rebranded)
];

/** Get all channels */
export function getAllChannels(): YouTubeChannel[] {
  return CHANNELS;
}

/** Get channels that cover a specific league */
export function getChannelsForLeague(code: string): YouTubeChannel[] {
  return CHANNELS.filter(c => c.leagues.includes(code));
}

/** Build an RSS feed URL for a channel */
export function rssUrl(channelId: string): string {
  return `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
}
