export interface Env {
  DB?: D1Database;
  VIDEOS?: R2Bucket;
  CACHE?: KVNamespace;
  METRICS?: AnalyticsEngineDataset;
  ASSETS?: { fetch: typeof fetch };
  ETL_WORKER?: Fetcher;
  BROWSER_FETCH?: Fetcher;
  SELFPING_API_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  SESSION_SECRET?: string;
  PIPELINE_RUNNER_TOKEN?: string;
  ANTHROPIC_API_KEY?: string;
  ENVIRONMENT?: string;
  RESEND_API_KEY?: string;
  AXIOM_API_TOKEN?: string;
  SENTRY_DSN?: string;
  DAILY_EMAIL_RECIPIENT?: string;
  TWITTER_PUBLIC_BEARER_TOKEN?: string;
}

// Auth constants
export const SESSION_COOKIE = 'footlama_session';
export const OAUTH_STATE_COOKIE = 'footlama_oauth_state';
export const RETURN_COOKIE = 'footlama_return_to';
export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
