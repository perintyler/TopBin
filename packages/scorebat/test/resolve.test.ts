import { describe, it, expect } from 'vitest';
import { extractEmbedId, extractMatchSlugs, buildEmbed } from '../src/index.js';

// Fixture captured from live ScoreBat API (Leverkusen vs Bayern, embed 69b597534c49d)
// The mixer + encrypted response are stable for a given embed — only the CF cookies expire.
import { decrypt, decodeNcdd, s6 } from '../src/resolve.js';

const FIXTURE = {
  response: {
    u: 'V1ZtcEtkMU13TlVaT1ZVcFJWa1JCT1E9PVZWb1YxWXhVazlqTWxaU1VGUXdQVTFXU2toWlYzTXhWMFphY2xOc1JsZFNSVVUxVldwQ2FsTkZNREpVU0dzMVRUSlJlbGt6Vm14V2VtdDRXa1ZvVjJGV2NGUk9WM0JwVFdwQ01sZHNZM2hoVm5CWVZWaGFZVk5HV2pOV1ZWWkhUV3hGZUdOSWFHbFdiRlYyV1d4ak5XRXhjRmxVYWtKYVltdHdiMWx0TVZOalIwcDBXWHBzVGxVeGNETlphMlJIVGxkTmVXSklWbWxTTW5neFYyeFJkMlZGY0hSVWJscHBVbnBzTlZWR2FHdGlNa1paVlcxNFMySnJOWFpaYWs1clkwZEtkRmR1V2xGV1JVWjBXV3hvVjAxR2NGVk5TR2hMWW10d2MxbHJVWGRrTUhCMFZtNVdXbFl3Y0hwWGJHUjNaV3hzV1ZGdVFsRldSVlowV1RJeFYyTXhRbFZSVkRBOQ==',
    x: 'V1ZtcEtkMU13TlVaT1ZVcFJWa1JCT1E9PVZWb1YxWXhVazlqTWxaU1VGUXdQVTFXU2toWlYzTXhWMFphY2xOc1JsZFNSVVUxVldwQ2FsTkZNREpVU0dzMVRUSlJlbGt6Vm14V2VtdDRXa1ZvVjJGV2NGUk9WM0JwVFdwQ01scEVTa2ROUm10NVduazVhMkZxUm5KYVJtaERWVlpHV1ZkclVsaGlhMW93Vm14Rk9WQlJQVDA9',
    d: 'VlZtcEtkMU13TlVaT1ZVcFJWa1JCT1E9PWpGa1YxWXhVazlqTWxaU1VGUXdQVTFXU2toWlYzTXhWMFphY2xOc1JsZFNSVVUxVDFSR1YxTkdXbkJYYkVVNVVGRTlQUT09',
    i: 'VlZtcEtkMU13TlVaT1ZVcFJWa1JCT1E9PUcxd1YxWXhVazlqTWxaU1VGUXdQVTFXU2toWlYzTXhWMFphY2xOc1JsZFNSVVUxWWtkc1QxWkhjM3BVYkZKT1RVWnNObFZVVm1GUlZEQTU=',
    s: 'VlZtcEtkMU13TlVaT1ZVcFJWa1JCT1E9PTFjMVYxWXhVazlqTWxaU1VGUXdQVTFXU2toWlYzTXhWMFphY2xOc1JsZFNSVVUxVlZRd1BRPT0=',
  },
  ncdd: {
    r: [
      { p: 'ZFE9PQ==-TWc9PQ==', a: 'WTNjOVBRPT0=-TXc9PQ==' },
      { p: 'V2xWRk9WQlJQVDA9-TkE9PQ==', a: 'V1ROak9WQlJQVDA9-TkE9PQ==' },
      { p: 'V1ROak9WQlJQVDA9-TkE9PQ==', a: 'V1ROak9WQlJQVDA5-TkE9PQ==' },
      { p: 'V1ZaRk9WQlJQVDA9-TkE9PQ==', a: 'V1ROak9WQlJQVDA5-TkE9PQ==' },
      { p: 'VmpKMFJrOVdRbEpRVkRBOQ==-TlE9PQ==', a: 'WTNjOVBRPT0=-TXc9PQ==' },
    ],
    mx: 'WWxobmR3PT0=-TXc9PQ==',
  },
  mx: {
    mx0: {
      s: [
        [2, 4, 'qoq'],
        [4, 3, 'cyr'],
        [1, 5, 'glx'],
      ] as [number, number, string][],
      s2: [
        ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~',
        'sxd-xz',
      ] as [string, string],
      n: 'CA4XkMkKwZlChVYHwJhR',
    },
  },
};

describe('extractEmbedId', () => {
  it('extracts ID from embed iframe HTML', () => {
    const html = '<iframe src="https://www.scorebat.com/embed/v/69b597534c49d/?utm_source=api">';
    expect(extractEmbedId(html)).toBe('69b597534c49d');
  });

  it('extracts ID from embed div wrapper', () => {
    const html = `<div><iframe src='https://www.scorebat.com/embed/v/abc123def4567/'></iframe></div>`;
    expect(extractEmbedId(html)).toBe('abc123def4567');
  });

  it('returns null for non-scorebat embeds', () => {
    expect(extractEmbedId('<iframe src="https://youtube.com/embed/abc">')).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(extractEmbedId('')).toBeNull();
  });
});

describe('buildEmbed', () => {
  it('builds YouTube iframe', () => {
    const result = buildEmbed('https://www.youtube.com/embed/dupPAvCZqmU?rel=0');
    expect(result).toContain('youtube.com/embed/dupPAvCZqmU');
    expect(result).toContain('<iframe');
    expect(result).toContain('allowfullscreen');
  });

  it('builds Dailymotion iframe', () => {
    const result = buildEmbed('https://www.dailymotion.com/embed/video/x8abc');
    expect(result).toContain('dailymotion.com/embed/video/x8abc');
  });

  it('returns null for unknown services', () => {
    expect(buildEmbed('https://example.com/video')).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(buildEmbed('')).toBeNull();
  });
});

describe('decodeNcdd', () => {
  it('decodes obfuscated ncdd rules', () => {
    const decoded = decodeNcdd(FIXTURE.ncdd);
    // mx should decode to a mixer key like "mx0"
    expect(decoded.mx).toBe('mx0');
    // Rules should decode to single-letter field names
    expect(decoded.r.length).toBe(5);
    for (const rule of decoded.r) {
      expect(rule.p).toMatch(/^[a-z]$/);
      expect(rule.a).toMatch(/^(s|s2|n)$/);
    }
  });
});

describe('decrypt', () => {
  it('decrypts encrypted video response to YouTube URL', () => {
    const result = decrypt(
      { response: FIXTURE.response, ncdd: FIXTURE.ncdd },
      FIXTURE.mx,
    );
    // u should be a YouTube embed URL
    expect(result.u).toContain('youtube.com/embed/');
    expect(result.u).toContain('dupPAvCZqmU');
    // x should be a YouTube watch URL
    expect(result.x).toContain('youtube.com/watch');
    // d should be the service name
    expect(result.d).toBe('YouTube');
    // s should be the service code
    expect(result.s).toBe('bt');
    // i should be the scorebat ID
    expect(result.i).toBe('69b597534c49d');
  });
});

describe('extractMatchSlugs', () => {
  it('extracts team slugs from match page URL', () => {
    expect(extractMatchSlugs('https://www.scorebat.com/sheffield-wednesday-vs-watford-live-stream/'))
      .toEqual(['sheffield-wednesday', 'watford']);
  });

  it('extracts simple team slugs', () => {
    expect(extractMatchSlugs('https://www.scorebat.com/espanyol-vs-oviedo-live-stream/'))
      .toEqual(['espanyol', 'oviedo']);
  });

  it('extracts hyphenated team slugs', () => {
    expect(extractMatchSlugs('https://www.scorebat.com/lille-vs-lorient-live-stream/'))
      .toEqual(['lille', 'lorient']);
  });

  it('returns null for non-match URLs', () => {
    expect(extractMatchSlugs('https://www.scorebat.com/video-api/v1/')).toBeNull();
  });

  it('returns null for embed URLs', () => {
    expect(extractMatchSlugs('https://www.scorebat.com/embed/v/69b597534c49d/')).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(extractMatchSlugs('')).toBeNull();
  });
});

// Fixture captured from live ScoreBat match feed API
// (Sheffield Wednesday vs Watford — the first highlight we fixed: f3fe152c4697cf8e0f66eb0d24ba225a)
// Decrypts to YouTube video ID oBgg6zuqfOo
const MATCH_FEED_FIXTURE = {
  ncdd: {
    r: [
      { p: 'V2tkNGVtTldhRlJPV0hCb1ZWUXdPUT09-TkE9PQ==', a: 'V1ROak9WQlJQVDA9-TkE9PQ==' },
      { p: 'VjJ0a05HVnRUbGRoUmxKUFYwVkthRlZXVVhkUFVUMDk=-TlE9PQ==', a: 'WTNjOVBRPT0=-TXc9PQ==' },
    ],
    mx: 'V1d4b2JtUjNQVDA9-TkE9PQ==',
  },
  mx: {
    mx0: {
      s: [
        [2, 4, 'qoq'],
        [4, 3, 'cyr'],
        [1, 5, 'glx'],
      ] as [number, number, string][],
      s2: [
        ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~',
        'sxd-xz',
      ] as [string, string],
      n: 'HA9XbMrKHZSCBViH0JhR',
    },
  },
  videos: [
    {
      id: 'VlZtcEtkMU13TlVaT1ZVcFJWa1JCT1E9PUcxd1YxWXhVazlqTWxaU1VGUXdQVTFXU2toWlYzTXhWMFphY2xOc1JsZFNSVVUxWWtkc1RsSXdWak5VYkZKSFlrWnNWVk5VU2xwVlZEQTU=',
      tt: '',
      sv: 'bt',
      si: 'V1ZtcEtkMU13TlVaT1ZVcFJWa1JCT1E9PVdwQ1YxWXhVazlqTWxaU1VGUXdQVTFXU2toWlYzTXhWMFphY2xOc1JsZFNSVVUxVTIwMVlXVnNiekphUm1oSFlsWlJlVTlFTUQwPQ==',
      ff: 1,
      t: 1773183057000,
      p: 0,
    },
  ],
};

describe('match feed decryption (Sheffield Wednesday vs Watford)', () => {
  it('decodes ncdd rules with v[*] array field patterns', () => {
    const decoded = decodeNcdd(MATCH_FEED_FIXTURE.ncdd);
    expect(decoded.mx).toBe('mx0');
    expect(decoded.r).toEqual([
      { p: 'v[*].si', a: 's' },
      { p: 'v[*].id', a: 's' },
    ]);
  });

  it('decrypts match feed video entries to YouTube video ID oBgg6zuqfOo', () => {
    const ncdd = decodeNcdd(MATCH_FEED_FIXTURE.ncdd);
    const mixer = MATCH_FEED_FIXTURE.mx[ncdd.mx as keyof typeof MATCH_FEED_FIXTURE.mx];

    // Apply s6 decryption directly to each v[*] field
    const vid = { ...MATCH_FEED_FIXTURE.videos[0] };
    for (const rule of ncdd.r) {
      const arrMatch = rule.p.match(/^v\[\*\]\.(.+)$/);
      if (!arrMatch) continue;
      const field = arrMatch[1] as keyof typeof vid;
      if (rule.a === 's' && mixer.s) {
        (vid as Record<string, unknown>)[field] = s6(vid[field] as string, mixer.s);
      }
    }

    // si = YouTube video ID
    expect(vid.si).toBe('oBgg6zuqfOo');
    // id = ScoreBat embed ID
    expect(vid.id).toBe('69b0a051ea26a');
    // sv = service code (bt = YouTube)
    expect(vid.sv).toBe('bt');
  });
});
