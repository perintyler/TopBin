export type VideoSource = 'twitter' | 'reddit' | 'youtube' | 'unknown';

/** Detect which download strategy to use based on the URL. */
export function detectSource(url: string): VideoSource {
  if (/video\.twimg\.com\//i.test(url)) return 'twitter';
  if (/v\.redd\.it\//i.test(url)) return 'reddit';
  if (/\.(mp4|webm|ogg|mov)(\?|$)/i.test(url)) return 'reddit'; // treat any direct video like reddit (curl)
  if (/youtube\.com\/(watch|shorts|embed)/i.test(url)) return 'youtube';
  if (/youtu\.be\//i.test(url)) return 'youtube';
  return 'unknown';
}
