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
const highlights = Array.from({ length: 10 }, (_, idx) => ({
  id: String(idx), uuid: String(idx), title: 'Goal', contentType: 'play',
  videoUrl: 'https://example.test/' + idx + '.mp4', durationSeconds: 15,
}));
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(10000);
  await page.route('**/*', route => {
    const { pathname, hostname } = new URL(route.request().url());
    if (hostname !== 'example.test') return route.abort();
    if (pathname.endsWith('.mp4')) return route.fulfill({ body: clip, contentType: 'video/mp4' });
    if (pathname.startsWith('/api/')) return route.fulfill({ json: pathname === '/api/feed/batch' ? { highlights } : {} });
    return route.fulfill({ path: dist + (pathname === '/' ? 'index.html' : pathname.slice(1)) });
  });
  await page.goto('https://example.test/');
  const expectPlaying = (index, muted = false) => page.waitForFunction(({ index, muted }) => {
    const players = [...document.querySelectorAll('video')].filter(v => !v.paused);
    return players.length === 1 && players[0].currentTime > 0 && players[0].muted === muted &&
      players[0].closest('.card').dataset.idx === String(index);
  }, { index, muted });
  await expectPlaying(0, true);
  await page.touchscreen.tap(180, 350);
  await page.waitForFunction(() => document.querySelector('video').paused);
  await page.touchscreen.tap(180, 350);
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
  console.log('Mobile feed passed');
} finally {
  await browser.close();
}
