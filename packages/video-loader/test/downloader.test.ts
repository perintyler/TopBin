import { describe, it, expect } from 'vitest';
import { downloadVideo, downloadToFile } from '../src/downloader.js';
import { detectSource } from '../src/sources.js';
import type { VideoMetadata } from '../src/downloader.js';

describe('detectSource', () => {
  it('detects twitter', () => {
    expect(detectSource('https://video.twimg.com/amplify_video/123/vid/avc1/1080x1080/abc.mp4?tag=21')).toBe('twitter');
  });

  it('detects reddit', () => {
    expect(detectSource('https://v.redd.it/abc123/CMAF_480.mp4?source=fallback')).toBe('reddit');
  });

  it('detects youtube watch', () => {
    expect(detectSource('https://www.youtube.com/watch?v=abc123')).toBe('youtube');
  });

  it('detects youtube shorts', () => {
    expect(detectSource('https://www.youtube.com/shorts/abc123')).toBe('youtube');
  });

  it('detects direct mp4 as reddit', () => {
    expect(detectSource('https://example.com/video.mp4')).toBe('reddit');
  });

  it('returns unknown for unsupported', () => {
    expect(detectSource('https://example.com/page')).toBe('unknown');
  });
});

describe('downloadVideo (streaming)', { timeout: 120_000 }, () => {
  it('streams a twitter video to the upload callback', { timeout: 30_000 }, async () => {
    let receivedMetadata: VideoMetadata | null = null;
    let receivedBytes = 0;

    const result = await downloadVideo({
      url: 'https://video.twimg.com/amplify_video/2031410401921888262/vid/avc1/1080x1350/6ESnkggFZEfm0Vgb.mp4?tag=21',
      upload: async (stream, metadata) => {
        receivedMetadata = metadata;
        // Consume the stream to count bytes
        for await (const chunk of stream as AsyncIterable<Uint8Array>) {
          receivedBytes += chunk.length;
        }
      },
    });

    expect(result.source).toBe('twitter');
    expect(receivedMetadata!.source).toBe('twitter');
    expect(receivedMetadata!.contentType).toContain('video');
    expect(receivedBytes).toBeGreaterThan(100_000);
  });

  it('streams a reddit video to the upload callback', { timeout: 30_000 }, async () => {
    let receivedBytes = 0;

    const result = await downloadVideo({
      url: 'https://v.redd.it/80rlzigsu8og1/CMAF_480.mp4?source=fallback',
      upload: async (stream) => {
        for await (const chunk of stream as AsyncIterable<Uint8Array>) {
          receivedBytes += chunk.length;
        }
      },
    });

    expect(result.source).toBe('reddit');
    expect(receivedBytes).toBeGreaterThan(100_000);
  });

  it('streams a youtube short to the upload callback', { timeout: 60_000 }, async () => {
    let receivedMetadata: VideoMetadata | null = null;
    let receivedBytes = 0;

    const result = await downloadVideo({
      url: 'https://www.youtube.com/watch?v=jMna91WyG5M',
      upload: async (stream, metadata) => {
        receivedMetadata = metadata;
        for await (const chunk of stream as AsyncIterable<Uint8Array>) {
          receivedBytes += chunk.length;
        }
      },
    });

    expect(result.source).toBe('youtube');
    expect(receivedMetadata!.sizeBytes).toBeGreaterThan(100_000);
    expect(receivedBytes).toBeGreaterThan(100_000);
  });
});

describe('downloadToFile', { timeout: 120_000 }, () => {
  it('downloads a twitter video to disk', { timeout: 30_000 }, async () => {
    const { promises: fs } = await import('node:fs');
    const { join } = await import('node:path');
    const outDir = join(import.meta.dirname, '..', '.test-output');

    const result = await downloadToFile({
      url: 'https://video.twimg.com/amplify_video/2031410401921888262/vid/avc1/1080x1350/6ESnkggFZEfm0Vgb.mp4?tag=21',
      outDir,
      filename: 'test-twitter',
    });

    expect(result.source).toBe('twitter');
    expect(result.path).toContain('test-twitter.mp4');
    expect(result.sizeBytes).toBeGreaterThan(0);

    await fs.unlink(result.path);
  });
});
