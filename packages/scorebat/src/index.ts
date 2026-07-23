export {
  resolveVideo,
  resolveVideos,
  resolveMatchPage,
  extractEmbedId,
  extractMatchSlugs,
  type ResolvedVideo,
  type MatchFeedVideo,
} from './resolve.js';

/**
 * Build an iframe embed HTML string from a resolved ScoreBat video.
 * If the underlying video is YouTube, returns a YouTube embed.
 * Otherwise returns null (caller should fall back to ScoreBat embed).
 */
export function buildEmbed(embedUrl: string): string | null {
  if (!embedUrl) return null;

  // YouTube embed — return directly
  if (embedUrl.includes('youtube.com/embed/')) {
    return `<iframe src="${embedUrl}" width="100%" height="100%" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
  }

  // Dailymotion embed
  if (embedUrl.includes('dailymotion.com/embed/')) {
    return `<iframe src="${embedUrl}" width="100%" height="100%" frameborder="0" allow="autoplay" allowfullscreen></iframe>`;
  }

  return null;
}
