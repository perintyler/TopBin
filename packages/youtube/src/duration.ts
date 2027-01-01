/**
 * YouTube videos.list API for fetching duration and view counts.
 * Costs 1 quota unit per call, supports up to 50 video IDs per call.
 */

export interface VideoDetails {
  videoId: string;
  durationSeconds: number;
  duration: string;
  viewCount: number;
  embeddable?: boolean;
  uploadStatus?: string;
  privacyStatus?: string;
  liveBroadcastContent?: string;
  regionBlocked?: string[];
  regionAllowed?: string[];
}

interface YouTubeVideoItem {
  id: string;
  contentDetails?: {
    duration: string;
    regionRestriction?: { blocked?: string[]; allowed?: string[] };
  };
  statistics?: { viewCount: string };
  status?: { embeddable?: boolean; uploadStatus?: string; privacyStatus?: string };
  snippet?: { liveBroadcastContent?: string };
}

export function parseDuration(iso: string): number {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return (parseInt(m[1] || '0') * 3600) + (parseInt(m[2] || '0') * 60) + parseInt(m[3] || '0');
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Fetch duration and view count for a batch of video IDs.
 * Batches into groups of 50 (API max per call).
 * Each call costs 1 quota unit.
 */
export async function fetchVideoDetails(
  videoIds: string[],
  apiKey: string,
  fetchFn: typeof fetch = fetch,
): Promise<Map<string, VideoDetails>> {
  const results = new Map<string, VideoDetails>();
  if (videoIds.length === 0) return results;

  // Batch into groups of 50
  for (let i = 0; i < videoIds.length; i += 50) {
    const batch = videoIds.slice(i, i + 50);
    const params = new URLSearchParams({
      part: 'contentDetails,statistics,status,snippet',
      id: batch.join(','),
      key: apiKey,
    });

    try {
      const res = await fetchFn(
        `https://www.googleapis.com/youtube/v3/videos?${params}`,
        { signal: AbortSignal.timeout(10_000) },
      );

      if (!res.ok) {
        const text = await res.text();
        console.error(`[youtube-rss] videos.list error ${res.status}: ${text.slice(0, 200)}`);
        continue;
      }

      const data = await res.json() as { items?: YouTubeVideoItem[] };
      for (const v of data.items ?? []) {
        const secs = v.contentDetails ? parseDuration(v.contentDetails.duration) : 0;
        results.set(v.id, {
          videoId: v.id,
          durationSeconds: secs,
          duration: formatDuration(secs),
          viewCount: v.statistics ? parseInt(v.statistics.viewCount) || 0 : 0,
          embeddable: v.status?.embeddable !== false,
          uploadStatus: v.status?.uploadStatus,
          privacyStatus: v.status?.privacyStatus,
          liveBroadcastContent: v.snippet?.liveBroadcastContent,
          regionBlocked: v.contentDetails?.regionRestriction?.blocked,
          regionAllowed: v.contentDetails?.regionRestriction?.allowed,
        });
      }
    } catch (err) {
      console.error('[youtube-rss] videos.list batch failed:', err instanceof Error ? err.message : err);
    }
  }

  return results;
}
