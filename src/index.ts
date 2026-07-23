// Main API worker entry point
// Workflow classes and crons have moved to workers/etl
import * as Sentry from '@sentry/cloudflare';
import type { Env } from './env';

// Import the Hono app
import worker from './worker';

export default Sentry.withSentry(
  (env: Env) => ({
    dsn: env.SENTRY_DSN,
    tracesSampleRate: 0,
  }),
  worker satisfies ExportedHandler<Env>,
);
