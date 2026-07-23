/**
 * Analytics Engine metrics wrapper.
 * Writes structured data points for operational observability.
 *
 * Data point schema:
 * - blobs: up to 20 string fields (indexed for filtering)
 * - doubles: up to 20 numeric fields (aggregatable)
 */

type MetricsBinding = { writeDataPoint(event: { blobs?: string[]; doubles?: number[]; indexes?: string[] }): void };

let _metrics: MetricsBinding | null = null;

export function configureMetrics(binding: MetricsBinding | undefined) {
  _metrics = binding ?? null;
}

function write(blobs: string[], doubles: number[], index?: string) {
  if (!_metrics) return;
  _metrics.writeDataPoint({
    blobs,
    doubles,
    indexes: index ? [index] : undefined,
  });
}

export function trackApiRequest(path: string, method: string, cacheStatus: string, durationMs: number, statusCode: number) {
  write([path, method, cacheStatus], [durationMs, statusCode], path);
}

export function trackEtlRun(workflowType: string, status: string, durationMs: number, itemsProcessed: number) {
  write([workflowType, status], [durationMs, itemsProcessed], workflowType);
}

export function trackCacheOperation(keyPrefix: string, operation: string, hit: boolean) {
  write([keyPrefix, operation], [hit ? 1 : 0]);
}

export function trackStatsPriority(matchKey: string, source: string, decision: string, priorityRank: number) {
  write([matchKey, source, decision], [priorityRank]);
}
