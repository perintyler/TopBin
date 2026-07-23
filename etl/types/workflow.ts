// etl/types/workflow.ts
export interface EtlWorkflowParams {
  date: string;
  mode: 'full' | 'incremental';
}

export interface StatsWorkflowParams {
  matchKey: string;
  source: 'fbref' | 'sofascore' | 'espn' | 'fotmob';
}

export interface StoryWorkflowParams {
  batchSize?: number;
}
