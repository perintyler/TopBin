import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream, promises as fs } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { detectSource, type VideoSource } from './sources.js';

export interface DownloadOptions {
  /** Video URL (direct .mp4 or YouTube watch URL) */
  url: string;
  /**
   * Receives the video stream + metadata. Called once the video is ready.
   * For twitter/reddit, this is the HTTP response body (streamed directly, no disk).
   * For YouTube, this is a file stream from a temp file (yt-dlp writes to disk first).
   */
  upload: (stream: ReadableStream | NodeJS.ReadableStream, metadata: VideoMetadata) => Promise<void>;
  /** Max height for YouTube downloads (default: 720) */
  maxHeight?: number;
  /** Timeout in ms (default: 60000) */
  timeout?: number;
}

export interface VideoMetadata {
  source: VideoSource;
  contentType: string;
  sizeBytes?: number;
}

export interface DownloadResult {
  source: VideoSource;
  sizeBytes: number;
  durationMs: number;
}

/** Download a video and stream it to the provided upload callback. */
export async function downloadVideo(opts: DownloadOptions): Promise<DownloadResult> {
  const { url, upload, timeout = 60_000 } = opts;
  const source = detectSource(url);
  const start = Date.now();

  let sizeBytes: number;

  switch (source) {
    case 'twitter':
    case 'reddit':
      sizeBytes = await streamDirect(url, upload, source, timeout);
      break;
    case 'youtube':
      sizeBytes = await downloadYoutubeThenStream(url, upload, opts.maxHeight ?? 720, timeout);
      break;
    default:
      throw new Error(`Unsupported video source for URL: ${url}`);
  }

  return {
    source,
    sizeBytes,
    durationMs: Date.now() - start,
  };
}

/**
 * For convenience: download to a local file instead of streaming to a callback.
 * Wraps downloadVideo with a file-writing upload function.
 */
export async function downloadToFile(opts: {
  url: string;
  outDir: string;
  filename?: string;
  maxHeight?: number;
  timeout?: number;
}): Promise<DownloadResult & { path: string }> {
  const { url, outDir, timeout, maxHeight } = opts;

  await fs.mkdir(outDir, { recursive: true });

  const filename = opts.filename ?? urlToFilename(url);
  const outPath = join(outDir, filename + '.mp4');

  const result = await downloadVideo({
    url,
    maxHeight,
    timeout,
    upload: async (stream) => {
      const fileStream = createWriteStream(outPath);
      await pipeline(stream as NodeJS.ReadableStream, fileStream);
    },
  });

  return { ...result, path: outPath };
}

/** Fetch a direct URL and stream the body straight to the upload callback. No disk. */
async function streamDirect(
  url: string,
  upload: DownloadOptions['upload'],
  source: VideoSource,
  timeout: number,
): Promise<number> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeout),
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }

  if (!res.body) {
    throw new Error(`No response body for ${url}`);
  }

  const contentLength = parseInt(res.headers.get('Content-Length') || '0', 10);

  await upload(res.body, {
    source,
    contentType: res.headers.get('Content-Type') || 'video/mp4',
    sizeBytes: contentLength || undefined,
  });

  return contentLength;
}

/** Download YouTube via yt-dlp to a temp file, then stream that to the upload callback. */
async function downloadYoutubeThenStream(
  url: string,
  upload: DownloadOptions['upload'],
  maxHeight: number,
  timeout: number,
): Promise<number> {
  const ytdlp = await findYtDlp();
  const tempPath = join(tmpdir(), `topbin-${randomBytes(8).toString('hex')}.mp4`);

  try {
    // Step 1: yt-dlp writes to temp file
    await runYtDlp(ytdlp, url, tempPath, maxHeight, timeout);

    // Step 2: stream temp file to upload callback
    const stat = await fs.stat(tempPath);
    if (stat.size === 0) {
      throw new Error(`yt-dlp produced empty file for: ${url}`);
    }

    const fileStream = createReadStream(tempPath);
    await upload(fileStream, {
      source: 'youtube',
      contentType: 'video/mp4',
      sizeBytes: stat.size,
    });

    return stat.size;
  } finally {
    // Always clean up temp file
    await fs.unlink(tempPath).catch(() => {});
  }
}

function runYtDlp(ytdlp: string, url: string, outPath: string, maxHeight: number, timeout: number): Promise<void> {
  const args = [
    '-f', `best[height<=${maxHeight}]`,
    '--no-playlist',
    '--no-warnings',
    '-o', outPath,
    url,
  ];

  return new Promise<void>((resolve, reject) => {
    const proc = execFile(ytdlp, args, { timeout }, (err, _stdout, stderr) => {
      if (err) {
        reject(new Error(`yt-dlp failed: ${stderr || err.message}`));
      } else {
        resolve();
      }
    });
    proc.on('error', reject);
  });
}

/** Locate yt-dlp binary. */
async function findYtDlp(): Promise<string> {
  const paths = ['yt-dlp', '/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp'];
  for (const p of paths) {
    try {
      await new Promise<void>((resolve, reject) => {
        execFile(p, ['--version'], { timeout: 5000 }, (err) => err ? reject(err) : resolve());
      });
      return p;
    } catch { /* try next */ }
  }
  throw new Error('yt-dlp not found. Install it: brew install yt-dlp');
}

/** Convert a URL to a safe filename. */
function urlToFilename(url: string): string {
  const hash = simpleHash(url);
  const match = url.match(/\/([a-zA-Z0-9_-]{6,})\./);
  const slug = match ? match[1].slice(0, 20) : '';
  return slug ? `${slug}-${hash}` : hash;
}

function simpleHash(str: string): string {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h).toString(36);
}
