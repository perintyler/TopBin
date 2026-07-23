// etl/types/stat.ts
export interface Stat {
  match_key: string;
  stat_type: string;
  team: 'home' | 'away';
  value_decimal?: number;    // For percentages (0.0-1.0), ratings, xG
  value_int?: number;        // For counts (shots, passes, fouls)
  value_text?: string;       // For text values (formation: "4-3-3")
  unit: string;
  source: string;
  confidence?: number;
}
