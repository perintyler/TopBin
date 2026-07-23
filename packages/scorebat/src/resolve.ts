// ScoreBat video resolver — extracts the underlying video URL (usually YouTube)
// from ScoreBat's encrypted embed wrapper.
//
// Flow: embed page → init token → rftk API (CF signed cookies + mixer) → video API → decrypt

const RFTK_URL = 'https://api.scorebat.com/rftk/';
const DOMAIN = 'scorebat.com';

export interface ResolvedVideo {
  /** Embeddable URL (e.g. YouTube embed) */
  embedUrl: string;
  /** Watch URL (e.g. YouTube watch link) */
  watchUrl: string;
  /** Service name (e.g. "YouTube") */
  service: string;
  /** Service code from ScoreBat (e.g. "bt" = YouTube, "lnk" = external) */
  serviceCode: string;
  /** ScoreBat internal video ID */
  id: string;
}

/** A video entry from the match feed API. */
export interface MatchFeedVideo {
  /** ScoreBat embed ID */
  id: string;
  /** Source identifier (e.g. YouTube video ID when sv is "bt") */
  sourceId: string;
  /** Service code ("bt" = YouTube, "lnk" = external) */
  serviceCode: string;
  /** Timestamp (ms) */
  timestamp: number;
}

/** Extract the ScoreBat embed video ID from an embed HTML string or URL. */
export function extractEmbedId(embedHtml: string): string | null {
  const m = embedHtml.match(/scorebat\.com\/embed\/v\/([a-f0-9]+)/);
  return m ? m[1] : null;
}

/**
 * Resolve a ScoreBat embed to its underlying video URL.
 * Returns null if resolution fails (network error, unsupported format, etc.)
 */
export async function resolveVideo(embedId: string): Promise<ResolvedVideo | null> {
  try {
    // Step 1: Fetch embed page to get the init token
    const embedUrl = `https://www.scorebat.com/embed/v/${embedId}/`;
    const embedRes = await fetch(embedUrl, {
      headers: { 'User-Agent': 'FootLama/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!embedRes.ok) return null;

    const html = await embedRes.text();
    const tokenMatch = html.match(/i:\s*"([^"]+)"/);
    if (!tokenMatch) return null;
    const initToken = tokenMatch[1];

    // Step 2: Exchange init token for CloudFront signed cookies + mixer
    const rftk = await fetchRftk(initToken);
    if (!rftk) return null;

    // Step 3: Fetch encrypted video data
    const params = new URLSearchParams(rftk.cfcc);
    const videoUrl = `https://www.${DOMAIN}/api/v2cf/video/mbv/${embedId}/?${params}`;
    const videoRes = await fetch(videoUrl, {
      headers: {
        'User-Agent': 'FootLama/1.0',
        'Referer': embedUrl,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!videoRes.ok) return null;

    const videoData = await videoRes.json() as VideoApiResponse;
    if (!videoData.response || !videoData.ncdd) return null;

    // Step 4: Decrypt the response
    const decoded = decrypt(videoData, rftk.mx);

    if (!decoded.u || !decoded.i) return null;

    return {
      embedUrl: decoded.u,
      watchUrl: decoded.x || decoded.u,
      service: decoded.d || 'Unknown',
      serviceCode: decoded.s || '',
      id: decoded.i,
    };
  } catch {
    return null;
  }
}

/**
 * Resolve multiple ScoreBat embeds efficiently.
 * Shares a single rftk session across all resolutions.
 */
export async function resolveVideos(
  embedIds: string[],
): Promise<Map<string, ResolvedVideo | null>> {
  const results = new Map<string, ResolvedVideo | null>();
  if (embedIds.length === 0) return results;

  // We need one init token per embed (each page has its own), but we can
  // batch the resolutions. Fetch all embed pages in parallel first.
  const embedPages = await Promise.allSettled(
    embedIds.map(async (id) => {
      const url = `https://www.scorebat.com/embed/v/${id}/`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'FootLama/1.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return { id, token: null };
      const html = await res.text();
      const m = html.match(/i:\s*"([^"]+)"/);
      return { id, token: m ? m[1] : null };
    }),
  );

  // For each embed with a valid token, resolve via rftk + video API
  for (const result of embedPages) {
    if (result.status !== 'fulfilled' || !result.value.token) {
      if (result.status === 'fulfilled') {
        results.set(result.value.id, null);
      }
      continue;
    }

    const { id, token } = result.value;
    try {
      const rftk = await fetchRftk(token);
      if (!rftk) { results.set(id, null); continue; }

      const params = new URLSearchParams(rftk.cfcc);
      const videoUrl = `https://www.${DOMAIN}/api/v2cf/video/mbv/${id}/?${params}`;
      const videoRes = await fetch(videoUrl, {
        headers: {
          'User-Agent': 'FootLama/1.0',
          'Referer': `https://www.scorebat.com/embed/v/${id}/`,
        },
        signal: AbortSignal.timeout(8000),
      });

      if (!videoRes.ok) { results.set(id, null); continue; }

      const videoData = await videoRes.json() as VideoApiResponse;
      if (!videoData.response || !videoData.ncdd) { results.set(id, null); continue; }

      const decoded = decrypt(videoData, rftk.mx);
      if (!decoded.u || !decoded.i) { results.set(id, null); continue; }

      results.set(id, {
        embedUrl: decoded.u,
        watchUrl: decoded.x || decoded.u,
        service: decoded.d || 'Unknown',
        serviceCode: decoded.s || '',
        id: decoded.i,
      });
    } catch {
      results.set(id, null);
    }
  }

  return results;
}

/**
 * Extract team slugs from a ScoreBat match page URL.
 * e.g. "https://www.scorebat.com/espanyol-vs-oviedo-live-stream/" → ["espanyol", "oviedo"]
 */
export function extractMatchSlugs(pageUrl: string): [string, string] | null {
  const m = pageUrl.match(/scorebat\.com\/([a-z0-9-]+)-vs-([a-z0-9-]+)-live-stream/i);
  return m ? [m[1].toLowerCase(), m[2].toLowerCase()] : null;
}

/**
 * Resolve a ScoreBat match page URL to its video entries.
 * Uses the match feed API (/api/v2cf/feed/match/<team1>/<team2>/) which returns
 * all videos for the match, unlike resolveVideo() which resolves a single embed.
 */
export async function resolveMatchPage(matchPageUrl: string): Promise<MatchFeedVideo[]> {
  try {
    const slugs = extractMatchSlugs(matchPageUrl);
    if (!slugs) return [];

    // Step 1: Fetch match page to get the init token
    const pageRes = await fetch(matchPageUrl, {
      headers: { 'User-Agent': 'FootLama/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!pageRes.ok) return [];

    const html = await pageRes.text();
    const tokenMatch = html.match(/inittk["']?\s*[:=]\s*["']([^"']+)/);
    if (!tokenMatch) return [];

    // Step 2: Exchange init token for CloudFront signed cookies + mixer
    const rftk = await fetchRftk(tokenMatch[1]);
    if (!rftk) return [];

    // Step 3: Fetch match feed
    const params = new URLSearchParams(rftk.cfcc);
    const feedUrl = `https://www.${DOMAIN}/api/v2cf/feed/match/${slugs[0]}/${slugs[1]}/?${params}`;
    const feedRes = await fetch(feedUrl, {
      headers: {
        'User-Agent': 'FootLama/1.0',
        'Referer': matchPageUrl,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!feedRes.ok) return [];

    const feedData = await feedRes.json() as MatchFeedResponse;
    if (!feedData.response?.v || !feedData.ncdd) return [];

    // Step 4: Decrypt video entries
    const ncdd = decodeNcdd(feedData.ncdd);
    const mixer = rftk.mx[ncdd.mx];
    if (!mixer) return [];

    const videos: MatchFeedVideo[] = [];
    for (const entry of feedData.response.v) {
      const decrypted = { ...entry };
      for (const rule of ncdd.r) {
        const arrMatch = rule.p.match(/^v\[\*\]\.(.+)$/);
        if (!arrMatch) continue;
        const field = arrMatch[1] as keyof typeof decrypted;
        const val = decrypted[field];
        if (typeof val !== 'string') continue;
        try {
          switch (rule.a) {
            case 's':
              if (mixer.s) (decrypted as Record<string, unknown>)[field] = s6(val, mixer.s);
              break;
            case 's2':
              if (mixer.s2) {
                const offset = s2OffsFromMx(mixer.s2[1], mixer.s2[0]);
                (decrypted as Record<string, unknown>)[field] = s9(val, mixer.s2[0], offset);
              }
              break;
          }
        } catch { /* skip broken fields */ }
      }
      videos.push({
        id: String(decrypted.id),
        sourceId: String(decrypted.si),
        serviceCode: String(decrypted.sv),
        timestamp: Number(decrypted.t),
      });
    }

    return videos;
  } catch {
    return [];
  }
}

// --- Internal types ---

interface RftkResult {
  cfcc: Record<string, string>;
  mx: Record<string, MixerEntry>;
}

interface MixerEntry {
  s?: [number, number, string][];
  s2?: [string, string];
  n?: string;
}

interface NcddRule {
  p: string;
  a: string;
}

interface VideoApiResponse {
  response: Record<string, string>;
  ncdd: {
    r: { p: string; a: string }[];
    mx: string;
  };
}

interface MatchFeedVideoEntry {
  id: string;
  tt: string;
  sv: string;
  si: string;
  ff: number;
  p: number;
  t: number;
}

interface MatchFeedResponse {
  response: {
    v: MatchFeedVideoEntry[];
    [key: string]: unknown;
  };
  ncdd: {
    r: { p: string; a: string }[];
    mx: string;
  };
}

// --- rftk exchange ---

async function fetchRftk(initToken: string): Promise<RftkResult | null> {
  try {
    const res = await fetch(RFTK_URL, {
      method: 'POST',
      headers: {
        'User-Agent': 'FootLama/1.0',
        'Content-Type': 'application/x-www-form-urlencoded',
        'Referer': `https://www.${DOMAIN}/`,
        'Origin': `https://www.${DOMAIN}`,
      },
      body: `inittk=${encodeURIComponent(initToken)}`,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;

    const data = await res.json() as {
      response: {
        cfcc: Record<string, string>;
        mx?: Record<string, MixerEntry>;
        [key: string]: unknown;
      };
    };

    return {
      cfcc: data.response.cfcc,
      mx: (data.response.mx ?? {}) as Record<string, MixerEntry>,
    };
  } catch {
    return null;
  }
}

// --- Decryption (reverse-engineered from ScoreBat embed JS) ---

function b64decode(s: string): string {
  // Use Buffer in Node.js, atob in Cloudflare Workers / browsers.
  // Node's atob is stricter than the browser's and rejects some decoded intermediates,
  // so prefer Buffer when available.
  if (typeof Buffer !== 'undefined') return Buffer.from(s, 'base64').toString('binary');
  return atob(s);
}

function b64encode(s: string): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(s, 'binary').toString('base64');
  return btoa(s);
}

/** Decode an obfuscated string: base64-encoded N times, where N is double-base64-encoded in the suffix. */
function r2(str: string): string {
  const parts = str.split('-');
  let val = parts[0];
  const times = parseInt(b64decode(b64decode(parts[1])), 10);
  for (let i = 0; i < times; i++) {
    val = b64decode(val);
  }
  return val;
}

/** Base64-encode a string N times. */
function b9(str: string, times: number): string {
  let v = str;
  for (let i = 0; i < times; i++) {
    v = b64encode(v);
  }
  return v;
}

/** Remove `length` chars starting at `startIndex`. */
function r8(str: string, startIndex: number, length: number): string {
  return str.slice(0, startIndex) + str.slice(startIndex + length);
}

/** Decrypt using the 's' (splice) algorithm. */
/** Decrypt using the 's' (splice) algorithm. Exported for testing. */
export function s6(val: string, mixer: [number, number, string][]): string {
  let v = val;
  for (let i = mixer.length - 1; i >= 0; i--) {
    v = b64decode(v);
    const injected = b9(mixer[i][2], mixer[i][1]);
    v = r8(v, mixer[i][0], injected.length);
  }
  return b64decode(v);
}

/** Decrypt using the 's2' (substitution) algorithm. */
function s9(s: string, alph: string, offset: number): string {
  return s.replace(/./g, (ch) => {
    const idx = alph.indexOf(ch);
    if (idx < 0) return ch;
    return alph[(idx - offset + alph.length) % alph.length];
  });
}

function s2OffsFromMx(key: string, alph: string): number {
  return alph.indexOf(key);
}

/** Decrypt using the 'n' (numeric substitution) algorithm. */
function n5(s: string, mxp: Record<string, string>): string {
  return String(
    Number(
      s.replace(/./g, (c) => (mxp[c] !== undefined ? mxp[c] : c)),
    ),
  );
}

function m3(z: string): Record<string, string> {
  const r: Record<string, string> = {};
  let a = 0;
  for (let b = 1; b < z.length && a < 10; b++) {
    if (b & 1) {
      r[z[b]] = String(a++);
    }
  }
  return r;
}

/** Decode ncdd metadata. */
export function decodeNcdd(ncdd: VideoApiResponse['ncdd']): { mx: string; r: NcddRule[] } {
  return {
    mx: r2(ncdd.mx),
    r: ncdd.r.map((rule) => ({
      p: r2(rule.p),
      a: r2(rule.a),
    })),
  };
}

/** Apply decryption rules to the response using the mixer. */
export function decrypt(
  doc: Pick<VideoApiResponse, 'response' | 'ncdd'>,
  allMixers: Record<string, MixerEntry>,
): Record<string, string> {
  const ncdd = decodeNcdd(doc.ncdd);
  const mixer = allMixers[ncdd.mx];
  if (!mixer) return doc.response;

  const root = { ...doc.response };
  let s2Offset: number | undefined;
  let numMap: Record<string, string> | undefined;

  for (const rule of ncdd.r) {
    const key = rule.p;
    const alg = rule.a;
    const val = root[key];
    if (typeof val !== 'string') continue;

    try {
      switch (alg) {
        case 's':
          if (mixer.s) root[key] = s6(val, mixer.s);
          break;
        case 's2':
          if (mixer.s2) {
            if (s2Offset === undefined) {
              s2Offset = s2OffsFromMx(mixer.s2[1], mixer.s2[0]);
            }
            root[key] = s9(val, mixer.s2[0], s2Offset);
          }
          break;
        case 'n':
          if (mixer.n) {
            if (!numMap) numMap = m3(mixer.n);
            root[key] = n5(val, numMap);
          }
          break;
      }
    } catch { /* skip broken fields */ }
  }

  return root;
}
