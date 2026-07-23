// Re-export shared types from ETL
export type { Match } from '../../../etl/types/match';
export type { Highlight } from '../../../etl/types/highlight';

// Extractor interfaces (specific to highlight-collector)
export interface ExtractorResult<T> {
  data: T[];
  raw: unknown;
  source: string;
  extractedAt: string;
  /** embed ID → resolved result, for pre-warming caches at ingest time */
  resolvedEmbeds?: Map<string, { embedUrl: string; watchUrl: string; service: string }>;
}

export interface HighlightExtractor {
  extract(matches: import('../../../etl/types/match').Match[]): Promise<ExtractorResult<import('../../../etl/types/highlight').Highlight>>;
}

export interface CollectionResult {
  highlights: import('../../../etl/types/highlight').Highlight[];
  sources: Record<string, number>;
  extractedAt: string;
}
