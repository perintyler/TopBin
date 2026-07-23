// ── Client-side tracking (browser) ──────────────────────────────────────────

export function track(event: string, props: Record<string, unknown> = {}) {
  try {
    navigator.sendBeacon('/api/track', JSON.stringify({ event, ...props }));
  } catch {}
}

// ── Server-side logger (Cloudflare Worker → Axiom) ──────────────────────────

const AXIOM_DATASET = 'topbin';

interface AxiomConfig {
  apiToken: string;
}

type LogLevel = 'info' | 'debug' | 'warn' | 'error';

interface LogEntry {
  level: LogLevel;
  message: string;
  [key: string]: unknown;
}

interface ObservabilityEnv {
  ENVIRONMENT?: string;
  AXIOM_API_TOKEN?: string;
}

function axiomSecretsExist(env: ObservabilityEnv): boolean {
  return !!env.AXIOM_API_TOKEN;
}

function parseError(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    return {
      error_name: err.name,
      error_message: err.message,
      error_stack: err.stack,
      ...(err.cause != null ? { error_cause: String(err.cause) } : {}),
    };
  }
  if (typeof err === 'string') {
    return { error_message: err };
  }
  if (typeof err === 'object' && err !== null) {
    return { error_message: JSON.stringify(err) };
  }
  return { error_message: String(err) };
}

class Logger {
  private config: AxiomConfig | null = null;
  private useAxiom = false;
  private tags: Record<string, unknown> = {};
  private pending: Promise<Response>[] = [];

  configure(env: ObservabilityEnv) {
    this.useAxiom = env.ENVIRONMENT === 'production' && axiomSecretsExist(env);
    if (this.useAxiom) {
      this.config = { apiToken: env.AXIOM_API_TOKEN! };
    }
  }

  setTags(tags: Record<string, unknown>) {
    this.tags = { ...this.tags, ...tags };
  }

  resetTags() {
    this.tags = {};
    this.pending = [];
  }

  async flush() {
    await Promise.allSettled(this.pending);
    this.pending = [];
  }

  info(message: string, data?: Record<string, unknown>) {
    return this.send({ level: 'info', message, ...data });
  }

  debug(message: string, data?: Record<string, unknown>) {
    return this.send({ level: 'debug', message, ...data });
  }

  warn(message: string, data?: Record<string, unknown>) {
    return this.send({ level: 'warn', message, ...data });
  }

  error(message: string, errorOrData?: unknown, data?: Record<string, unknown>) {
    const errorFields = errorOrData != null ? parseError(errorOrData) : {};
    return this.send({ level: 'error', message, ...errorFields, ...data });
  }

  private send(entry: LogEntry): Promise<Response> | void {
    const merged = { ...this.tags, ...entry };
    if (!this.useAxiom) {
      console[entry.level](`[${entry.level}] ${entry.message}`, merged);
      return;
    }
    if (!this.config) return;
    const payload = [{
      _time: new Date().toISOString(),
      ...merged,
    }];
    const promise = fetch(`https://api.axiom.co/v1/datasets/${AXIOM_DATASET}/ingest`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.config.apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    this.pending.push(promise);
    return promise;
  }
}

export const logger = new Logger();
