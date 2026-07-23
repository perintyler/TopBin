// Types
export type {
  Highlight,
  HighlightInput,
  Match,
  MatchInput,
  ETLRun,
  ETLRunInput,
  Import,
  D1OutboxItem,
  Story,
  StoryInput,
  HighlightQueryOpts,
  MatchQueryOpts,
  FootystatsRawInput,
  FbrefRawInput,
  HighlightRow,
  MatchRow,
  D1OutboxRow,
  ImportRow,
  ETLRunRow,
  FootystatsRawRow,
  FbrefRawRow,
  MetaRow,
  StoryRow,
  HighlightWithStoryRow,
  HighlightWithMatchRow,
} from './types.js';

// Core
export {
  getDb,
  initDatabase,
  withTransaction,
  generateMatchSlug,
  uniqueMatchSlug,
  parseDurationToSeconds,
  REPLICATED_HIGHLIGHT_COLUMNS,
  REPLICATED_MATCH_COLUMNS,
  REPLICATED_IMPORT_COLUMNS,
  REPLICATED_ETL_RUN_COLUMNS,
} from './core.js';

// Highlights
export {
  upsertHighlight,
  upsertHighlights,
  getHighlightByMatchSlug,
  getHighlights,
  getHighlightsWithMatchData,
  markHighlightWatched,
  getWatchedIds,
  clearWatched,
  toggleHighlightLiked,
  getLikedIds,
  updateVideoEmbed,
  fixBrokenEspnVideos,
  getHighlightsBySource,
  getScorebatHighlights,
  rowToHighlight,
} from './highlights.js';

// Matches
export {
  upsertMatch,
  findMatchByKey,
  findMatchByTeams,
  findRecentMatchByTeams,
  getMatches,
  getRecentFinishedMatches,
  getMatchesMissingYouTubeHighlight,
  getMatchesMissingStats,
  getMatchesMissingStatsWithComp,
  getMatchesWithSparseStats,
  updateMatchStats,
  rowToMatch,
} from './matches.js';

// Outbox
export {
  enqueueD1Outbox,
  queueHighlightUpsertById,
  queueMatchUpsertById,
  queueImportUpsertById,
  queueETLRunUpsertById,
  claimD1OutboxBatch,
  markD1OutboxDone,
  markD1OutboxFailure,
  pruneDoneD1Outbox,
  getRecentD1OutboxErrors,
  getD1OutboxStatus,
  rowToD1OutboxItem,
} from './outbox.js';

// ETL & Imports
export {
  logETLRun,
  createImport,
  completeImport,
  getRecentImports,
  getETLStats,
  getReplicatedTableCounts,
} from './etl.js';

// Stories
export {
  upsertStory,
  upsertStories,
  getStoryByHighlightId,
  getStoriesByMatchKey,
  getHighlightsWithoutStories,
  getHighlightsWithStories,
  getStoryStats,
  deleteStoryByHighlightId,
  deleteOldStories,
  rowToStory,
} from './stories.js';

// Scrapers
export {
  insertFootystatsRaw,
  getScrapedMatchIds,
  getH2HCache,
  setH2HCache,
  getUnprocessedFootystatsRaw,
  markFootystatsProcessed,
  getFootystatsRawCount,
  insertFbrefRaw,
  markFbrefProcessed,
  getFbrefScheduleCache,
  getFbrefRawCount,
} from './scrapers.js';

// Backfill
export { backfillMatchKeys } from './backfill.js';

// Meta & Feedback
export {
  getMeta,
  setMeta,
  insertFeedback,
} from './meta.js';
