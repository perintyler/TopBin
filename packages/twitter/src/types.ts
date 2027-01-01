export interface TweetContext {
  text: string;
  hashtags: string[];
  mentions: string[];
  account: string;
  sourceAccountTeam?: string;
}

export interface TweetMatchResult {
  home: string;
  away: string;
  homeScore?: number;
  awayScore?: number;
  league: string;
}

export interface TwitterHighlight {
  id: string;
  title: string;
  homeTeam: string;
  awayTeam: string;
  homeScore?: number;
  awayScore?: number;
  league: string;
  videoUrl: string;
  videoEmbed?: string;
  thumbnailUrl?: string;
  publishedAt: string;
  source: 'twitter';
  sourceAccount: string;
  durationSeconds?: number;
  playback?: { low: string; high: string };
}

export interface TimeWindow {
  from?: Date;
  to?: Date;
}

export interface TwitterAccountConfig {
  handle: string;
  category: string;
  enabled: boolean;
  notes?: string;
}

export interface TwitterConfig {
  accounts_per_run: number;
  accounts: TwitterAccountConfig[];
}

export interface ParsedTweet {
  text: string;
  createdAt: string;
  tweetId: string;
  videoUrl?: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  playback?: { low: string; high: string };
  hashtags: string[];
  mentions: string[];
  urls: string[];
}
