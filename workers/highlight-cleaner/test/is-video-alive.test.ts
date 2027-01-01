import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isVideoAlive, type HighlightRow } from '../src/index.js';

// Mock global fetch
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

beforeEach(() => {
  mockFetch.mockReset();
});

function row(overrides: Partial<HighlightRow>): HighlightRow {
  return { id: 'test-1', video_url: null, video_embed: null, source: null, ...overrides };
}

describe('isVideoAlive', () => {
  // --- ScoreBat match pages (no embed) ---

  it('marks ScoreBat match page with 0 videos as dead', async () => {
    // This is the exact case for highlight 82c4c50917c9d56262a493e07c3e1cec
    // (Newcastle United - Barcelona) — ScoreBat page exists but has no videos
    mockFetch
      // Step 1: page fetch returns HTML with inittk
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve('<script>inittk="faketoken123"</script>'),
      })
      // Step 2: rftk exchange
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          response: { cfcc: { Policy: 'x', Signature: 'y', 'Key-Pair-Id': 'z' } },
        }),
      })
      // Step 3: match feed returns 0 videos
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ response: { v: [] } }),
      });

    const alive = await isVideoAlive(row({
      video_url: 'https://www.scorebat.com/barcelona-vs-newcastle-united-live-stream/',
      video_embed: null,
    }));

    expect(alive).toBe(false);
  });

  it('keeps ScoreBat match page with videos alive', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve('<script>inittk="faketoken123"</script>'),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          response: { cfcc: { Policy: 'x', Signature: 'y', 'Key-Pair-Id': 'z' } },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ response: { v: [{ sv: 'bt', si: 'abc123' }] } }),
      });

    const alive = await isVideoAlive(row({
      video_url: 'https://www.scorebat.com/espanyol-vs-oviedo-live-stream/',
      video_embed: null,
    }));

    expect(alive).toBe(true);
  });

  it('marks ScoreBat match page as dead when page has no inittk', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve('<html><body>no token here</body></html>'),
    });

    const alive = await isVideoAlive(row({
      video_url: 'https://www.scorebat.com/foo-vs-bar-live-stream/',
      video_embed: null,
    }));

    expect(alive).toBe(false);
  });

  it('marks ScoreBat match page as dead when rftk exchange fails', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve('<script>inittk="faketoken123"</script>'),
      })
      .mockResolvedValueOnce({ ok: false });

    const alive = await isVideoAlive(row({
      video_url: 'https://www.scorebat.com/foo-vs-bar-live-stream/',
      video_embed: null,
    }));

    expect(alive).toBe(false);
  });

  // --- streamff/streamin ---

  it('marks dead streamff video as dead', async () => {
    // CDN returns 404
    mockFetch.mockResolvedValueOnce({ ok: false, status: 404 });

    const alive = await isVideoAlive(row({
      video_url: 'https://streamin.link/v/edd6ec75',
    }));

    expect(alive).toBe(false);
    expect(mockFetch).toHaveBeenCalledWith(
      'https://cdn.streamff.one/edd6ec75.mp4',
      expect.objectContaining({ method: 'HEAD' }),
    );
  });

  it('keeps live streamff video alive', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true });

    const alive = await isVideoAlive(row({
      video_url: 'https://streamff.com/v/abc123',
    }));

    expect(alive).toBe(true);
  });

  // --- YouTube ---

  it('marks dead YouTube video as dead', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 404 });

    const alive = await isVideoAlive(row({
      video_url: 'https://www.youtube.com/watch?v=deadVideoId',
    }));

    expect(alive).toBe(false);
  });

  it('keeps live YouTube video alive', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true });

    const alive = await isVideoAlive(row({
      video_url: 'https://www.youtube.com/watch?v=liveVideoId',
      video_embed: '<iframe src="https://www.youtube.com/embed/liveVideoId"></iframe>',
    }));

    expect(alive).toBe(true);
  });

  // --- Reddit DASH (v.redd.it) ---

  it('marks dead v.redd.it URLs as dead when DASH manifest fails', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 404 });

    const alive = await isVideoAlive(row({
      video_url: 'https://v.redd.it/cj0a5b60mktg1',
    }));

    expect(alive).toBe(false);
    expect(mockFetch).toHaveBeenCalledWith(
      'https://v.redd.it/cj0a5b60mktg1/DASHPlaylist.mpd',
      expect.objectContaining({ method: 'HEAD' }),
    );
  });

  // --- Direct video ---

  it('marks dead direct mp4 as dead', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 404 });

    const alive = await isVideoAlive(row({
      video_url: 'https://example.com/video.mp4',
    }));

    expect(alive).toBe(false);
  });

  // --- Unknown ---

  it('assumes alive when no check matches', async () => {
    const alive = await isVideoAlive(row({
      video_url: 'https://some-unknown-host.com/video',
    }));

    expect(alive).toBe(true);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
