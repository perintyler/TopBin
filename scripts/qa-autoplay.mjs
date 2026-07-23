/**
 * QA script: verify autoplay works across all highlight types
 * Run: node scripts/qa-autoplay.mjs
 */

import { chromium } from 'playwright';
import * as crypto from 'crypto';

const BASE_URL = 'http://localhost:8788';
const SESSION_SECRET = 'test-secret-key-12345';
const SESSION_COOKIE = 'footlama_session';
const TEST_EMAIL = process.env.TEST_EMAIL || 'test@example.com';

// Mirror makeSessionToken from auth middleware (Node.js WebCrypto)
async function makeSessionToken(secret, email) {
  const payload = `${email}:${Date.now()}`;
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await globalThis.crypto.subtle.sign('HMAC', keyMaterial, new TextEncoder().encode(payload));
  const sigB64 = Buffer.from(sig).toString('base64');
  return Buffer.from(`${payload}|${sigB64}`).toString('base64');
}

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function main() {
  const sessionToken = await makeSessionToken(SESSION_SECRET, TEST_EMAIL);

  const browser = await chromium.launch({
    headless: false,
    args: ['--autoplay-policy=no-user-gesture-required'],
  });

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, // iPhone-like
  });

  // Set auth cookie
  await context.addCookies([{
    name: SESSION_COOKIE,
    value: sessionToken,
    domain: 'localhost',
    path: '/',
    httpOnly: false,
    secure: false,
  }]);

  const page = await context.newPage();

  // Capture console errors
  const errors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', err => errors.push(err.message));

  console.log('🔍 Opening app...');
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await sleep(1000);

  // Check if we're redirected to login
  const url = page.url();
  if (url.includes('/login') || url.includes('/auth')) {
    console.error('❌ Redirected to login — auth cookie may have failed');
    await browser.close();
    return;
  }
  console.log('✅ Authenticated, at:', url);

  // Fetch the feed to understand what highlight types we have
  const feedRes = await page.evaluate(async () => {
    const r = await fetch('/api/feed/batch', { credentials: 'include' });
    return r.json();
  });

  console.log('\n📋 Feed summary:');
  const highlights = feedRes.highlights || [];
  const bySource = {};
  const byType = {};
  for (const h of highlights) {
    bySource[h.source] = (bySource[h.source] || 0) + 1;
    const type = h.videoEmbed ? (h.videoEmbed.includes('youtube') ? 'youtube-embed' :
                                 h.videoEmbed.includes('scorebat') ? 'scorebat-embed' :
                                 h.videoEmbed.includes('twitter') ? 'twitter-embed' : 'other-embed')
                              : h.videoUrl ? 'direct-video' : 'no-video';
    byType[type] = (byType[type] || 0) + 1;
  }
  console.log('  By source:', bySource);
  console.log('  By type:', byType);
  console.log('  Total:', highlights.length);

  // Wait for feed to render
  await sleep(2000);

  // ─── Test 1: First card autoplays ─────────────────────────────────────────
  console.log('\n🧪 Test 1: First card autoplays on load...');
  await sleep(1500); // give autoplay delay time

  const firstCardActive = await page.evaluate(() => {
    // Check if any video element is playing or iframe is present
    const video = document.querySelector('.card[data-idx="0"] video');
    const iframe = document.querySelector('.card[data-idx="0"] iframe');
    const hasVideo = !!video;
    const hasIframe = !!iframe;
    const playing = video ? !video.paused : false;
    const iframeSrc = iframe ? iframe.src : null;
    return { hasVideo, hasIframe, playing, iframeSrc };
  });
  console.log('  First card state:', firstCardActive);

  if (firstCardActive.playing) {
    console.log('  ✅ Direct video is playing');
  } else if (firstCardActive.hasIframe) {
    const src = firstCardActive.iframeSrc || '';
    const hasAutoplay = src.includes('autoplay=1');
    const hasMute = src.includes('mute=1');
    console.log(`  ℹ️  Iframe present — autoplay=1: ${hasAutoplay}, mute=1: ${hasMute}`);
    if (hasAutoplay) {
      console.log('  ✅ Iframe has autoplay=1');
    } else {
      console.log('  ❌ Iframe missing autoplay=1');
    }
  } else {
    console.log('  ⚠️  No video or iframe found on first card');
  }

  // Take screenshot of first card
  await page.screenshot({ path: '/tmp/qa-autoplay-card0.png' });
  console.log('  📸 Screenshot saved: /tmp/qa-autoplay-card0.png');

  // ─── Test 2: Walk through cards, test each type ───────────────────────────
  console.log('\n🧪 Test 2: Scroll through cards and check each type...');

  const results = [];
  const maxCards = Math.min(highlights.length, 10);

  for (let i = 0; i < maxCards; i++) {
    // Scroll to card
    await page.evaluate((idx) => {
      const card = document.querySelector(`.card[data-idx="${idx}"]`);
      if (card) card.scrollIntoView({ behavior: 'instant', block: 'center' });
    }, i);

    await sleep(1200); // let IntersectionObserver + 400ms delay trigger

    const state = await page.evaluate((idx) => {
      const card = document.querySelector(`.card[data-idx="${idx}"]`);
      if (!card) return { error: 'card not found' };
      const video = card.querySelector('video');
      const iframe = card.querySelector('iframe');
      return {
        idx,
        hasVideo: !!video,
        hasIframe: !!iframe,
        videoPaused: video ? video.paused : null,
        videoMuted: video ? video.muted : null,
        iframeSrc: iframe ? iframe.src : null,
      };
    }, i);

    const h = highlights[i];
    const source = h?.source || 'unknown';
    const videoType = state.hasIframe ? 'iframe' : state.hasVideo ? 'direct' : 'none';

    let status = '⚠️';
    let detail = '';

    if (state.hasVideo && !state.videoPaused) {
      status = '✅';
      detail = `direct video playing (muted: ${state.videoMuted})`;
    } else if (state.hasIframe) {
      const src = state.iframeSrc || '';
      const hasAutoplay = src.includes('autoplay=1');
      const hasMute = src.includes('mute=1') || src.includes('mute=0');
      const isYT = src.includes('youtube.com');
      const isSB = src.includes('scorebat.com');
      const isTW = src.includes('twitter.com') || src.includes('platform.x.com');
      const platform = isYT ? 'YouTube' : isSB ? 'Scorebat' : isTW ? 'Twitter' : 'other';
      status = hasAutoplay ? '✅' : '❌';
      detail = `${platform} iframe — autoplay=1: ${hasAutoplay}, mute param: ${hasMute}`;
    } else if (videoType === 'none') {
      status = '⚪';
      detail = 'no video element (not active or no video)';
    }

    results.push({ i, source, videoType, status, detail });
    console.log(`  [${i}] ${status} source=${source} type=${videoType} — ${detail}`);
  }

  // ─── Test 3: Deep-link specific source types ──────────────────────────────
  console.log('\n🧪 Test 3: Testing YouTube, Scorebat, Twitter via deep links...');

  const deepLinkTests = [
    { label: 'YouTube',  uuid: 'e2fcfe7fe2fa65232980deeef8301e1a', expectAutoplay: true,  platform: 'youtube.com' },
    { label: 'Scorebat', uuid: '13c634db5a4df2dd9c3a09746bad7012', expectAutoplay: true,  platform: 'scorebat.com' },
    { label: 'Twitter',  uuid: 'todo', expectAutoplay: true, platform: 'twimg.com' },
  ].filter(t => t.uuid !== 'todo');

  for (const test of deepLinkTests) {
    await page.goto(`${BASE_URL}/highlights/${test.uuid}`, { waitUntil: 'networkidle' });
    await sleep(1800); // wait for autoplay delay

    const state = await page.evaluate(() => {
      const card = document.querySelector('.card[data-idx="0"]');
      if (!card) return { error: 'no card' };
      const video = card.querySelector('video');
      const iframe = card.querySelector('iframe');
      return {
        hasVideo: !!video,
        hasIframe: !!iframe,
        videoPaused: video ? video.paused : null,
        videoMuted: video ? video.muted : null,
        iframeSrc: iframe ? iframe.src : null,
      };
    });

    let status = '⚠️';
    let detail = '';

    if (state.error) {
      detail = state.error;
    } else if (state.hasVideo && !state.videoPaused) {
      status = '✅';
      detail = `direct video playing (muted: ${state.videoMuted})`;
    } else if (state.hasIframe) {
      const src = state.iframeSrc || '';
      const hasAutoplay = src.includes('autoplay=1');
      const hasMute = src.includes('mute=1') || src.includes('mute=0');
      const correctPlatform = src.includes(test.platform);
      status = hasAutoplay ? '✅' : '❌';
      detail = `iframe src has autoplay=1: ${hasAutoplay}, mute param: ${hasMute}, correct platform: ${correctPlatform}`;
      if (hasAutoplay && test.label === 'YouTube') {
        // Also check mute=1 is present for YouTube
        if (!src.includes('mute=1')) {
          status = '❌';
          detail += ' — MISSING mute=1 (YouTube will block autoplay without it)';
        }
      }
    } else if (state.hasVideo && state.videoPaused) {
      status = '❌';
      detail = 'video present but paused (autoplay failed)';
    } else {
      detail = 'no video or iframe rendered';
    }

    console.log(`  ${test.label}: ${status} — ${detail}`);
    results.push({ i: `deep:${test.label}`, source: test.label, videoType: state.hasIframe ? 'iframe' : 'direct', status, detail });
    await page.screenshot({ path: `/tmp/qa-autoplay-${test.label.toLowerCase()}.png` });
    console.log(`    📸 /tmp/qa-autoplay-${test.label.toLowerCase()}.png`);
  }

  // ─── Test 4: YouTube mute toggle ──────────────────────────────────────────
  console.log('\n🧪 Test 4: YouTube mute=1 → mute=0 toggle...');
  await page.goto(`${BASE_URL}/highlights/e2fcfe7fe2fa65232980deeef8301e1a`, { waitUntil: 'networkidle' });
  await sleep(1500);

  const ytBefore = await page.evaluate(() => {
    const iframe = document.querySelector('.card[data-idx="0"] iframe');
    return iframe ? iframe.src : null;
  });
  console.log(`  Before toggle: mute=${ytBefore?.match(/[?&]mute=(\d)/)?.[1] ?? 'not found'}`);

  const muteBtn = page.locator('[data-action="mute"]').first();
  if (await muteBtn.count() > 0) {
    await muteBtn.click({ force: true }); // may be visually hidden but still in DOM
    await sleep(800);
    const ytAfter = await page.evaluate(() => {
      const iframe = document.querySelector('.card[data-idx="0"] iframe');
      return iframe ? iframe.src : null;
    });
    const before = ytBefore?.match(/[?&]mute=(\d)/)?.[1];
    const after = ytAfter?.match(/[?&]mute=(\d)/)?.[1];
    console.log(`  After toggle:  mute=${after ?? 'not found'}`);
    if (before !== after && after !== undefined) {
      console.log('  ✅ mute param toggled correctly');
    } else {
      console.log('  ❌ mute param did not change');
    }
  } else {
    console.log('  ⚠️  Mute button not found by selector — trying screenshot for manual check');
    await page.screenshot({ path: '/tmp/qa-autoplay-yt-mute.png' });
  }

  // ─── Summary ──────────────────────────────────────────────────────────────
  console.log('\n📊 Summary:');
  const pass = results.filter(r => r.status === '✅').length;
  const fail = results.filter(r => r.status === '❌').length;
  const warn = results.filter(r => r.status === '⚠️').length;
  console.log(`  ✅ Pass: ${pass}  ❌ Fail: ${fail}  ⚠️  Warn: ${warn}`);

  if (errors.length > 0) {
    console.log('\n🔴 Console errors:');
    errors.forEach(e => console.log(' ', e));
  }

  await page.screenshot({ path: '/tmp/qa-autoplay-final.png' });
  console.log('\n📸 Final screenshot: /tmp/qa-autoplay-final.png');

  console.log('\n🎬 Keeping browser open for 8s for manual inspection...');
  await sleep(8000);
  await browser.close();
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
