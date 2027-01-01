// Read-only smoke test of the deployed guest API and its mobile renditions.
// node scripts/qa-plays.mjs [origin] [sample size per batch]
import assert from 'node:assert/strict';

const origin = new URL(process.argv[2] || 'https://topbin.live');
const sample = Number(process.argv[3] ?? 2);
assert(Number.isInteger(sample) && sample >= 0 && sample <= 16);
const ids = new Set(), excluded = new Set(), fixtures = new Set(), providers = new Set();
const sizes = [];
const request = async (url, headers = {}) => {
  const response = await fetch(new URL(url, origin), {
    headers, redirect: 'error', signal: AbortSignal.timeout(12000),
  });
  assert(response.ok, 'HTTP ' + response.status);
  return response;
};
async function range(url, bytes) {
  const response = await request('/api/video-proxy?url=' + encodeURIComponent(url), { Range: 'bytes=' + bytes });
  assert.equal(response.status, 206);
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') || '');
  assert(match);
  assert.equal(+match[2] - +match[1], 1);
  assert.equal(bytes === '0-1' ? +match[1] : +match[2] - +match[3] + 1, 0);
  assert.equal((await response.arrayBuffer()).byteLength, 2);
  return +match[3];
}
async function check(clip) {
  const shared = await (await request('/api/feed/share/' + encodeURIComponent(clip.uuid))).json();
  assert.equal(shared.highlight.id, clip.id);
  assert.equal(shared.highlight.videoUrl, clip.videoUrl);
  if (clip.source === 'twitter') {
    const size = await range(clip.videoUrl, '0-1');
    assert.equal(await range(clip.videoUrl, '-2'), size);
    if (clip.lowUrl && clip.lowUrl !== clip.videoUrl) await range(clip.lowUrl, '0-1');
    sizes.push(size);
  }
}

let exhausted = false;
for (let i = 0; i < 20 && excluded.size <= 300; i++) {
  const params = new URLSearchParams({ exclude: [...excluded].join(',') });
  const batch = await (await request('/api/feed/batch?' + params)).json();
  assert.equal(batch.guest, true);
  assert(Array.isArray(batch.highlights));
  if (batch.highlights.length === 0) { exhausted = true; break; }
  const games = new Set();
  for (const h of batch.highlights) {
    assert(!excluded.has(h.id), 'Repeated play ' + h.id);
    assert(h.matchKey && !games.has(h.matchKey), 'Repeated fixture in one batch');
    assert.equal(h.contentType, 'play');
    assert(h.durationSeconds >= 8 && h.durationSeconds <= 60);
    assert(h.videoUrl.startsWith('https://'));
    ids.add(h.id);
    excluded.add(h.id);
    for (const id of h.alternateIds || []) excluded.add(id);
    games.add(h.matchKey);
    fixtures.add(h.matchKey);
    providers.add(h.source);
  }
  for (const clip of batch.highlights.slice(0, sample)) await check(clip);
}
assert(ids.size, 'Empty guest feed');
sizes.sort((a,b) => a-b);
console.log({ plays: ids.size, matches: fixtures.size, exhausted, providers: [...providers],
  mobileFilesChecked: sizes.length, medianBytes: sizes[Math.floor(sizes.length / 2)] });
