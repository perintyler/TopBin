// etl/types/highlight.ts
export interface Highlight {
  source: string;
  source_account?: string;
  title: string;
  home_team: string;
  away_team: string;
  home_score?: number;
  away_score?: number;
  video_url?: string;
  video_embed?: string;
  video_embed_fallback?: string;
  thumbnail_url?: string;
  match_key?: string;
  match_date?: string;
  published_at: string;
  duration_seconds?: number;
  playback?: { low: string; high: string };
  league?: string;
  league_code?: string;
  regionRestriction?: { allowed?: string[]; blocked?: string[] };
  youtube_id?: string; // stable ID like 'youtube-abc123' for upsert
  external_id?: string; // deterministic provider ID for dedup
  content_type?: 'highlight' | 'commentary' | 'play';
}
