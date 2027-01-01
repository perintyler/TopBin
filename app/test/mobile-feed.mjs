// After building app/, run node app/test/mobile-feed.mjs with Chrome and ffmpeg installed.
// Exercise the real player and browser scroll snapping without an account or network.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
assert.ok(existsSync(dist + 'index.html'), 'Build the app first');
const clip = execFileSync('ffmpeg', [
  '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=green:size=180x320:rate=12',
  '-t', '15', '-c:v', 'libx264', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', '-',
]);
const highlights = Array.from({ length: 120 }, (_, idx) => ({
  id: String(idx), uuid: String(idx), title: 'Goal', contentType: 'play',
  videoUrl: 'https://example.test/' + idx + '.mp4', durationSeconds: 15,
}));
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(10000);
  function serve(route) {
    const { pathname, hostname } = new URL(route.request().url());
    if (hostname !== 'example.test') return route.abort();
    if (pathname.endsWith('.mp4')) return route.fulfill({ body: clip, contentType: 'video/mp4' });
    if (pathname.startsWith('/api/')) return route.fulfill({ json: pathname === '/api/feed/batch' ? { highlights } : {} });
    return route.fulfill({ path: dist + (pathname === '/' ? 'index.html' : pathname.slice(1)) });
  }
  await page.route('**/*', serve);
  await page.goto('https://example.test/');
  const expectPlaying = (index, muted = false) => page.waitForFunction(({ index, muted }) => {
    const players = [...document.querySelectorAll('video')].filter(v => !v.paused);
    return players.length === 1 && players[0].currentTime > 0 && players[0].muted === muted &&
      players[0].closest('.card').dataset.idx === String(index);
  }, { index, muted });
  await expectPlaying(0, true);
  await page.touchscreen.tap(180, 350);
  await page.waitForFunction(() => document.querySelector('video').paused);
  const settings = page.locator('[aria-label="Open settings"]').first();
  const close = page.locator('.modal-close-btn');
  await settings.tap();
  await close.tap();
  await page.waitForTimeout(400);
  assert.ok(await page.locator('video').first().evaluate(v => v.paused), 'settings resumed a manual pause');
  await page.touchscreen.tap(180, 350);
  await expectPlaying(0, true);
  await settings.tap();
  await page.waitForFunction(() => [...document.querySelectorAll('video')].every(v => v.paused));
  await close.tap();
  await expectPlaying(0, true);
  await page.locator('[data-action="mute"]').first().tap();
  await expectPlaying(0);

  // The previous observer lost both videos when a drag exposed 45% of
  // the next card, then snapped back without crossing the midpoint.
  await page.locator('.feed').evaluate(async el => {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    el.style.scrollSnapType = 'none';
    el.scrollTop = el.clientHeight * .45;
    await frame(); await frame(); await frame();
    el.scrollTop = 0;
    el.style.scrollSnapType = '';
    await frame(); await frame(); await frame();
  });
  await expectPlaying(0);
  const cdp = await page.context().newCDPSession(page);
  for (let i = 0; i < 3; i++) {
    const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 190, y }] : [] });
    await touch('touchStart', 650);
    for (let y = 580; y >= 90; y -= 70) {
      // Pace the gesture like a finger drag. A burst of CDP events in the
      // same frame produces device-dependent fling velocities.
      await page.waitForTimeout(20);
      await touch('touchMove', y);
    }
    await touch('touchEnd');
    await page.waitForFunction(i => document.querySelector('.feed').scrollTop === innerHeight * i, i + 1);
  }
  await expectPlaying(3);
  // Rotate during playback once the last inertial scroll has finished.
  await page.waitForFunction(() => document.querySelector('.card-video.active video').currentTime > .5);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(() => {
    const feed = document.querySelector('.feed');
    return feed.clientHeight === 390 && feed.scrollTop === feed.clientHeight * 3;
  });
  await expectPlaying(3);
  // Jump far enough to evict earlier players, then reverse direction rapidly.
  for (const index of [46, 93, 92, 91, 92, 16, 0]) {
    await page.locator('.feed').evaluate((feed, i) => { feed.scrollTop = i * feed.clientHeight; }, index);
    await expectPlaying(index);
    assert.equal(await page.locator('.card').count(), highlights.length);
    assert.ok(await page.locator('.card-video').count() <= 5);
    assert.ok(await page.locator('video').count() <= 2);
  }
  // The empty part of the stats strip used to intercept Share on short screens.
  await page.setViewportSize({ width: 568, height: 260 });
  await expectPlaying(0);
  const blocked = await page.locator('.card[data-idx="0"] button:visible').evaluateAll(buttons =>
    buttons.filter(button => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return !button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }).map(button => button.ariaLabel)
  );
  assert.deepEqual(blocked, []);

  // WebKit permission belongs to the element. Exercise that path under
  // Chrome as well so a new element per swipe cannot silently regress it.
  const safari = await browser.newPage({
    viewport: { width: 390, height: 678 }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
  });
  safari.setDefaultTimeout(10000);
  await safari.route('**/*', serve);
  await safari.goto('https://example.test/');
  await safari.waitForFunction(() => document.querySelector('video')?.currentTime > 0);
  await safari.locator('[data-action="mute"]').first().tap();
  const owner = await safari.locator('.active video').elementHandle();
  for (const index of [1, 2, 3, 2, 1, 0]) {
    await safari.locator('.feed').evaluate((feed, i) => { feed.scrollTop = i * feed.clientHeight; }, index);
    await safari.waitForFunction(({ index, owner }) => {
      const v = document.querySelector('.active video');
      return v === owner && !v.muted && v.currentTime > 0 && !v.paused &&
        Number(v.closest('.card').dataset.idx) === index;
    }, { index, owner });
  }
  // A hung media request never fires error. Recovery should still work
  // without leaving this card or reloading the page.
  const stalled = await browser.newPage({ isMobile: true, hasTouch: true });
  await stalled.route('**/*', serve);
  await stalled.route('**/0.mp4', async route => {
    await new Promise(resolve => setTimeout(resolve, 16000));
    await route.abort().catch(() => {});
  }, { times: 1 });
  await stalled.goto('https://example.test/', { waitUntil: 'domcontentloaded' });
  await stalled.getByText('Tap to retry', { exact: true }).tap({ timeout: 15000 });
  await stalled.waitForFunction(() => document.querySelector('.active video')?.currentTime > 0, null, { timeout: 5000 });
  console.log('Mobile feed passed');
} finally {
  await browser.close();
}
