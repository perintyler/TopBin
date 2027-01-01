<script>
  import { getContext, createEventDispatcher, onDestroy, afterUpdate } from 'svelte';
  import { loadHlsLib } from '$lib/video-adapters';
  import { noteStall, planPlayback, watchSession } from '$lib/playback';

  export let url = '';
  export let originalUrl = '';
  export let lowUrl = '';
  export let trackEngagement = false;
  export let embed = '';
  export let embedFallback = '';
  export let highlightId = '';
  export let suspended = false;
  export let isActive = false;
  export let shouldPreload = false;
  export let isMuted = true;
  export let index = 0;

  const dispatch = createEventDispatcher();

  let videoEl;
  let pendingPlay = null;
  let rafId = null;
  let progressPct = 0;
  let isPaused = true;
  let tapFlash = false;
  let tapFlashTimer = null;
  let resolvedStreamainUrl = null;
  let streamainResolving = false;
  let embedFailed = false;
  let fallbackActive = false;
  let embedTimer = null;
  let hlsInstance = null;
  let isBuffering = false;
  let resolvedScorebatUrl = null;
  let resolvedScorebatEmbed = null;
  let scorebatResolving = false;
  let lastStreamainUrl = null;
  let lastScorebatEmbedId = null;
  let resolutionFailed = false;

  let plan = null;
  let quality = 0;
  let stallTimer = null;
  let restorePosition = 0;
  let visit = null;

  function preparePlan(nearby, standard, low, original) {
    if (!nearby) {
      plan = null;
      quality = 0;
    } else if (!plan) {
      plan = planPlayback(standard, low, original);
    }
  }
  $: preparePlan(isActive || shouldPreload, url, lowUrl, originalUrl);

  function startVisit() {
    if (isActive && trackEngagement && !visit) visit = watchSession();
  }

  function endVisit() {
    if (!visit) return;
    const metrics = visit.finish(videoEl);
    visit = null;
    dispatch('engagement', metrics);
  }
  $: if (isActive && trackEngagement) startVisit();
  else endVisit();

  function cancelStall() {
    clearTimeout(stallTimer);
    stallTimer = null;
  }

  function switchRendition() {
    cancelStall();
    if (!videoEl || !plan?.urls[quality + 1]) return false;
    visit?.stop(videoEl);
    stopProgress();
    restorePosition = videoEl.currentTime || restorePosition;
    pendingPlay = null;
    isBuffering = true;
    quality++;
    return true;
  }

  function restorePlayback() {
    if (!videoEl || !restorePosition || !Number.isFinite(videoEl.duration)) return;
    // Safari may expose metadata before it knows which ranges are seekable.
    // Retry on canplay/progress, and never rewind if playback already caught up.
    if (videoEl.currentTime >= restorePosition) {
      restorePosition = 0;
      return;
    }
    const target = Math.min(restorePosition, Math.max(0, videoEl.duration - .1));
    const ranges = videoEl.seekable;
    if (!ranges.length || ranges.end(ranges.length - 1) < target) return;
    visit?.stop(videoEl);
    videoEl.currentTime = target;
    restorePosition = 0;
  }

  // Convert streamff URLs to direct CDN MP4
  function resolveStreamff(u) {
    if (!u) return null;
    const m = u.match(/(?:streamff\.(?:link|com)|streamin\.link)\/v\/([a-zA-Z0-9]+)/);
    if (m) return `https://cdn.streamff.one/${m[1]}.mp4`;
    return null;
  }

  // Extract Streamain ID from URL
  function getStreamainId(u) {
    if (!u) return null;
    const m = u.match(/streamain\.com\/(?:en\/)?([a-zA-Z0-9]+)\/watch/);
    return m ? m[1] : null;
  }

  // Resolve Streamain URL to direct CDN MP4 via server
  async function resolveStreamain(u) {
    const id = getStreamainId(u);
    if (!id) return;
    if (streamainResolving) return;
    streamainResolving = true;
    resolutionFailed = false;
    try {
      const resp = await fetch(`/api/video-proxy/resolve-streamain?id=${id}`);
      if (resp.ok) {
        const data = await resp.json();
        if (data.url) {
          resolvedStreamainUrl = '/api/video-proxy?url=' + encodeURIComponent(data.url);
        } else {
          resolutionFailed = true;
        }
      } else {
        resolutionFailed = true;
      }
    } catch { resolutionFailed = true; } finally {
      streamainResolving = false;
    }
  }

  // Normalize URL: resolve hosting services to playable formats
  function resolveUrl(u) {
    return resolveStreamff(u) || u;
  }

  function isStreamainUrl(u) {
    return u && /streamain\.com\/.*\/watch/i.test(u);
  }

  function isDirectVideo(u) {
    if (!u) return false;
    return /\.(mp4|webm|ogg|mov|m3u8)(\?|$)/i.test(u);
  }

  function isHlsUrl(u) {
    return u && /\.m3u8(\?|$)/i.test(u);
  }

  let hlsAttachGen = 0;
  let attachedHlsSrc = '';
  let userPaused = false;
  let mediaError = false;

  async function attachHls(video, src) {
    detachHls();
    if (!isHlsUrl(src)) return;
    const gen = ++hlsAttachGen;
    attachedHlsSrc = src;
    mediaError = false;
    const HlsLib = await loadHlsLib();
    if (gen !== hlsAttachGen || !isActive || !video) return;
    if (HlsLib && HlsLib.isSupported()) {
      let networkRetries = 0;
      let mediaRecovered = false;
      hlsInstance = new HlsLib({
        startLevel: -1,
        maxBufferLength: 15,
        maxMaxBufferLength: 30,
        maxBufferSize: 20 * 1000 * 1000,
        abrBandWidthFactor: 0.95,
        abrBandWidthUpFactor: 0.7,
      });
      hlsInstance.loadSource(src);
      hlsInstance.attachMedia(video);
      hlsInstance.on(HlsLib.Events.MANIFEST_PARSED, () => tryAutoplay(video));
      hlsInstance.on(HlsLib.Events.ERROR, (_ev, data) => {
        if (!data?.fatal || !hlsInstance) return;
        if (data.type === HlsLib.ErrorTypes.NETWORK_ERROR && networkRetries < 2) {
          networkRetries++;
          hlsInstance.startLoad();
        } else if (data.type === HlsLib.ErrorTypes.MEDIA_ERROR && !mediaRecovered) {
          mediaRecovered = true;
          hlsInstance.recoverMediaError();
        } else {
          detachHls();
          mediaError = true;
          isBuffering = false;
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src;
      video.loop = true;
      video.load();
      tryAutoplay(video);
    }
  }

  function detachHls() {
    hlsAttachGen++;
    attachedHlsSrc = '';
    if (hlsInstance) {
      hlsInstance.destroy();
      hlsInstance = null;
    }
  }

// Utility: set a URL param on the src attribute of an iframe in HTML
  function setEmbedSrcParam(html, param, value) {
    if (!html) return html;
    return html.replace(/(src=")([^"]+)(")/i, (match, pre, src, post) => {
      try {
        const u = new URL(src);
        u.searchParams.set(param, value);
        return pre + u.toString() + post;
      } catch {
        return match;
      }
    });
  }

  // Convert YouTube watch/live URLs to embed iframes
  function youtubeEmbedFromUrl(u) {
    if (!u) return null;
    const watchMatch = u.match(/youtube\.com\/watch\?v=([^&]+)/);
    const liveMatch = u.match(/youtube\.com\/live\/([^?&]+)/);
    const videoId = watchMatch?.[1] || liveMatch?.[1];
    if (!videoId) return null;
    return `<iframe width="560" height="315" src="https://www.youtube.com/embed/${videoId}?rel=0&modestbranding=1&playsinline=1&showinfo=0&iv_load_policy=3&disablekb=1&autoplay=1&mute=1" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
  }

  function proxyUrl(u) {
    if (u && /video\.twimg\.com\//i.test(u)) {
      return '/api/video-proxy?url=' + encodeURIComponent(u);
    }
    return u;
  }

  // Extract ScoreBat embed ID from embed HTML
  function getScorebatEmbedId(html) {
    if (!html) return null;
    const m = html.match(/scorebat\.com\/embed\/v\/([a-f0-9]+)/);
    return m ? m[1] : null;
  }

  // Check if URL is a ScoreBat match page (no embed, just a page URL)
  function isScorebatMatchUrl(u) {
    return u && /scorebat\.com\/[a-z0-9-]+-vs-[a-z0-9-]+-live-stream/i.test(u);
  }

  // Check if the primary embed is a ScoreBat embed (not YouTube/Dailymotion)
  $: scorebatEmbedId = getScorebatEmbedId(embed);
  $: isScorebatPrimaryEmbed = !!scorebatEmbedId && !embed.includes('youtube.com') && !embed.includes('dailymotion.com');
  $: isScorebatMatchPage = !embed && isScorebatMatchUrl(url);

  // Reset per-item resolver state when props change on a reused component instance
  $: if (url !== lastStreamainUrl) {
    resolvedStreamainUrl = null;
    streamainResolving = false;
    resolutionFailed = false;
    lastStreamainUrl = url;
  }

  $: if (scorebatEmbedId !== lastScorebatEmbedId || (isScorebatMatchPage && url !== lastStreamainUrl)) {
    resolvedScorebatUrl = null;
    resolvedScorebatEmbed = null;
    scorebatResolving = false;
    resolutionFailed = false;
    lastScorebatEmbedId = scorebatEmbedId;
  }

  function retryResolution() {
    resolutionFailed = false;
    resolvedScorebatUrl = null;
    resolvedScorebatEmbed = null;
    resolvedStreamainUrl = null;
    scorebatResolving = false;
    streamainResolving = false;
    // Reactive statements will re-trigger resolution on next tick
  }

  // Resolve ScoreBat embed to underlying video URL
  async function resolveScorebat(embedId) {
    if (scorebatResolving) return;
    scorebatResolving = true;
    resolutionFailed = false;
    try {
      const resp = await fetch(`/api/video-proxy/resolve-scorebat?id=${embedId}`);
      if (resp.ok) {
        const data = await resp.json();
        if (data.embedUrl) {
          // If it's a YouTube/Dailymotion embed, build iframe and sanitize
          if (data.embedUrl.includes('youtube.com/embed/') || data.embedUrl.includes('dailymotion.com/embed/')) {
            const raw = `<iframe src="${data.embedUrl}" width="100%" height="100%" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
            const sanitized = sanitizeEmbed(raw);
            if (sanitized) resolvedScorebatEmbed = sanitized;
            else resolutionFailed = true;
          } else if (data.watchUrl) {
            // External video — use the watch URL directly
            resolvedScorebatUrl = data.watchUrl;
          } else {
            resolutionFailed = true;
          }
        } else {
          resolutionFailed = true;
        }
      } else {
        resolutionFailed = true;
      }
    } catch { resolutionFailed = true; } finally {
      scorebatResolving = false;
    }
  }

  // Resolve ScoreBat match page URL to YouTube embed
  async function resolveScorebatMatch(matchUrl) {
    if (scorebatResolving) return;
    scorebatResolving = true;
    resolutionFailed = false;
    try {
      const resp = await fetch(`/api/video-proxy/resolve-scorebat-match?url=${encodeURIComponent(matchUrl)}`);
      if (resp.ok) {
        const data = await resp.json();
        if (data.embedUrl) {
          const raw = `<iframe src="${data.embedUrl}" width="100%" height="100%" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
          const sanitized = sanitizeEmbed(raw);
          if (sanitized) resolvedScorebatEmbed = sanitized;
          else resolutionFailed = true;
        } else {
          resolutionFailed = true;
        }
      } else {
        resolutionFailed = true;
      }
    } catch { resolutionFailed = true; } finally {
      scorebatResolving = false;
    }
  }

  // Trigger ScoreBat resolution when a ScoreBat embed is the primary embed (guarded by !resolutionFailed)
  $: if ((isScorebatPrimaryEmbed && (isActive || shouldPreload)) && !resolvedScorebatEmbed && !resolvedScorebatUrl && !scorebatResolving && !resolutionFailed) {
    resolveScorebat(scorebatEmbedId);
  }

  // Trigger ScoreBat match page resolution when URL is a match page with no embed
  $: if (isScorebatMatchPage && (isActive || shouldPreload) && !resolvedScorebatEmbed && !resolvedScorebatUrl && !scorebatResolving && !resolutionFailed) {
    resolveScorebatMatch(url);
  }

  // Trigger Streamain resolution when URL changes
  $: if ((isActive || shouldPreload) && isStreamainUrl(activeUrl) && !resolvedStreamainUrl && !streamainResolving && !resolutionFailed) {
    resolveStreamain(activeUrl);
  }

  // When ScoreBat resolution yields a YouTube/DM embed, swap it in as the embed
  // When it yields a direct URL, use that as the effective URL instead
  $: scorebatResolvedDirect = isScorebatPrimaryEmbed && !!resolvedScorebatUrl;
  $: activeUrl = scorebatResolvedDirect ? resolvedScorebatUrl : (plan?.urls[quality] || url);
  $: resolvedEmbedSrc = resolvedScorebatEmbed || embed;

  $: resolvedUrl = resolveUrl(activeUrl);
  // Streamain URLs get resolved to direct MP4 via server; treat as direct video
  $: isStreamainResolved = isStreamainUrl(activeUrl) && !!resolvedStreamainUrl;
  $: isDirect = isDirectVideo(resolvedUrl) || isStreamainResolved;
  $: videoSrc = isStreamainResolved ? resolvedStreamainUrl : (isDirect ? proxyUrl(resolvedUrl) : resolvedUrl);
  // HLS URLs are managed by hls.js (or native on iOS) — no native src attribute needed
  $: nativeVideoSrc = isHlsUrl(videoSrc) ? undefined : videoSrc;
  $: generatedEmbed = !isDirect && !resolvedEmbedSrc && !isStreamainUrl(activeUrl) ? youtubeEmbedFromUrl(resolvedUrl) : null;
  // Prefer direct video over embed when both exist (e.g. Twitter highlights
  // provide both a twimg MP4 and an embed iframe — the direct URL is more reliable)
  // When ScoreBat resolved to a direct URL, drop the ScoreBat embed in favor of the resolved URL
  $: effectiveEmbed = isDirect ? '' : (scorebatResolvedDirect ? '' : (resolvedEmbedSrc || generatedEmbed || ''));
  $: isIframe = !!effectiveEmbed;
  $: isExternalLink = !isDirect && !effectiveEmbed && !isStreamainUrl(activeUrl) && activeUrl;
  $: processedEmbed = processEmbed(effectiveEmbed);
  // True while waiting for ScoreBat/Streamain resolution before anything can render
  $: isResolving = isActive && !processedEmbed && !isDirect && !isExternalLink && !showExternalYoutubeFallback && (scorebatResolving || streamainResolving || isScorebatPrimaryEmbed || isScorebatMatchPage || isStreamainUrl(activeUrl));
  // True when resolution finished but yielded nothing — show retry UI
  $: isStuck = isActive && resolutionFailed && !processedEmbed && !isDirect && !isExternalLink && !isResolving;

  function decodeHtmlEntities(str) {
    const textarea = document.createElement('textarea');
    textarea.innerHTML = str;
    return textarea.value;
  }

  const TRUSTED_EMBED_HOSTS = [
    'youtube.com', 'youtube-nocookie.com', 'www.youtube.com',
    'scorebat.com', 'www.scorebat.com',
    'streamable.com', 'www.streamable.com',
    'streamja.com', 'www.streamja.com',
    'reddit.com', 'www.reddit.com', 'old.reddit.com',
    'redditmedia.com', 'www.redditmedia.com',
    'dailymotion.com', 'www.dailymotion.com',
    'platform.twitter.com', 'platform.x.com',
    'espn.com', 'www.espn.com',
  ];

  function isTrustedSrc(src) {
    try {
      const hostname = new URL(src).hostname;
      return TRUSTED_EMBED_HOSTS.some(h => hostname === h || hostname.endsWith('.' + h));
    } catch {
      return false;
    }
  }

  function sanitizeEmbed(html) {
    if (!html) return '';
    // Parse iframes only — extract src and rebuild safely
    const iframeMatch = html.match(/<iframe[^>]+src=["']([^"']+)["'][^>]*>/i);
    if (!iframeMatch) return '';
    const src = iframeMatch[1];
    if (!isTrustedSrc(src)) return '';
    return `<iframe src="${src.replace(/"/g, '&quot;')}" width="100%" height="100%" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen style="position:absolute;inset:0;"></iframe>`;
  }

  function processEmbed(raw) {
    if (!raw) return '';
    let e = raw;
    // decode HTML entities (Reddit oembed stores encoded HTML)
    if (e.includes('&lt;') || e.includes('&amp;')) {
      e = decodeHtmlEntities(e);
    }
    // add params to youtube embeds
    if (e.includes('youtube.com/embed/') && !e.includes('rel=0')) {
      e = e.replace(
        /(youtube\.com\/embed\/[^"?]*)(\??)([^"]*)(")/,
        (m, base, q, params, quote) => {
          const sep = params ? '&' : '';
          return base + '?' + params + sep + 'rel=0&modestbranding=1&playsinline=1&showinfo=0&iv_load_policy=3&disablekb=1&autoplay=1&mute=1&enablejsapi=1' + quote;
        }
      );
    }
    // add autoplay to scorebat embeds
    if (e.includes('scorebat.com/embed/') && !e.includes('autoplay=')) {
      e = e.replace(
        /(scorebat\.com\/embed\/[^"?]*)(\??)([^"]*)(")/,
        (m, base, q, params, quote) => {
          const sep = params ? '&' : '';
          return base + '?' + params + sep + 'autoplay=1' + quote;
        }
      );
    }
    // Sanitize: only allow iframes from trusted sources
    return sanitizeEmbed(e);
  }

  // Leave preloaded videos silent. Assigning muted=false after a muted play()
  // has already started makes mobile Safari pause playback without warning.
  $: if (videoEl) videoEl.muted = !isActive || isMuted;

  let lastProgressTime = 0;
  function startProgress(timestamp = 0) {
    if (!videoEl || !videoEl.duration) return;
    // Throttle to ~15fps — plenty for a progress bar
    if (timestamp - lastProgressTime >= 66) {
      lastProgressTime = timestamp;
      visit?.sample(videoEl);
      progressPct = (videoEl.currentTime / videoEl.duration) * 100;
    }
    rafId = requestAnimationFrame(startProgress);
  }

  function stopProgress() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
  }

  function onVideoPlay() {
    isPaused = false;
    isBuffering = false;
  }

  function onVideoPause() {
    visit?.stop(videoEl);
    cancelStall();
    isPaused = true;
    isBuffering = false;
    stopProgress();
  }

  function onVideoEnded() {
    visit?.stop(videoEl);
    cancelStall();
    isPaused = true;
    isBuffering = false;
    stopProgress();
  }

  function onVideoError() {
    if (switchRendition()) return;
    visit?.stop(videoEl);
    isBuffering = false;
    mediaError = true;
    stopProgress();
  }

  function retryVideo() {
    if (!videoEl || !isActive) return;
    mediaError = false;
    userPaused = false;
    isBuffering = true;
    restorePosition = videoEl.currentTime || restorePosition;
    if (isHlsUrl(videoSrc)) attachHls(videoEl, videoSrc);
    else {
      videoEl.load();
      tryAutoplay(videoEl);
    }
  }

  function onVideoWaiting() {
    if (!videoEl || !isActive || userPaused || suspended || document.hidden || videoEl.paused) return;
    visit?.stop(videoEl);
    isBuffering = true;
    if (stallTimer !== null) return;
    const canDowngrade = !plan?.limited && !!plan?.urls[quality + 1];
    stallTimer = setTimeout(() => {
      stallTimer = null;
      if (!videoEl || !isActive || userPaused || suspended || document.hidden || videoEl.readyState >= 3) return;
      noteStall();
      if (canDowngrade && switchRendition()) return;
      // A stalled connection can leave play() pending without an error event.
      // Offer recovery even on the lowest rendition or in data saver mode.
      videoEl.pause();
      pendingPlay = null;
      mediaError = true;
      isBuffering = false;
    }, canDowngrade ? (videoEl.currentTime ? 1600 : 2600) : 12000);
  }

  function onVideoPlaying() {
    if (!isActive || userPaused || suspended || document.hidden) {
      videoEl?.pause();
      return;
    }
    cancelStall();
    visit?.play(videoEl);
    isPaused = false;
    stopProgress();
    startProgress();
    dispatch('playing');
    isBuffering = false;
  }

  function onVideoCanPlay() {
    restorePlayback();
    cancelStall();
    isBuffering = false;
  }

  async function tryAutoplay(video) {
    if (!video || video !== videoEl || !isActive || suspended || document.hidden || userPaused || mediaError ||
        !video.paused || pendingPlay === video) return;
    pendingPlay = video;
    video.muted = isMuted;
    try {
      const started = video.play();
      if (video.readyState < 3) onVideoWaiting();
      await started;
    } catch (error) {
      // Rapid swiping aborts pending plays. Only a policy denial on the visible
      // player should change sound state for the rest of the feed.
      if (video !== videoEl || !isActive || userPaused || error.name !== 'NotAllowedError') return;
      if (!video.muted) {
        video.muted = true;
        dispatch('forcemute');
        try {
          await video.play();
          return;
        } catch (retry) {
          if (retry.name !== 'NotAllowedError' || video !== videoEl || !isActive) return;
        }
      }
      cancelStall();
      userPaused = true;
      isPaused = true;
      isBuffering = false;
    } finally {
      if (pendingPlay === video) pendingPlay = null;
    }
  }

  const inlinePlayback = getContext('inlinePlayback');

  function mountPlayer(container, options) {
    let release;
    let shared;
    function update({ src, active }) {
      const reuse = !!(inlinePlayback && active && src && trackEngagement);
      if (!videoEl || reuse !== shared) {
        release?.();
        shared = reuse;
        if (shared) inlinePlayback.release?.();
        const video = shared ? inlinePlayback.video : document.createElement('video');
        videoEl = video;
        video.playsInline = true;
        video.setAttribute('referrerpolicy', 'no-referrer');
        const events = {
          loadedmetadata: restorePlayback, progress: restorePlayback,
          seeking: () => visit?.seeking(video),
          seeked: () => { if (!video.paused && video.readyState >= 3) visit?.play(video); },
          play: onVideoPlay, pause: onVideoPause, ended: onVideoEnded,
          error: onVideoError, click: onVideoClick, waiting: onVideoWaiting,
          playing: onVideoPlaying,
          canplay: () => { onVideoCanPlay(); tryAutoplay(video); },
          stalled: () => { if (video.readyState < 3) onVideoWaiting(); },
        };
        for (const [name, fn] of Object.entries(events)) video.addEventListener(name, fn);
        const visibility = followVisibility(video);
        container.append(video);
        release = () => {
          if (videoEl !== video) return;
          visit?.stop(video);
          for (const [name, fn] of Object.entries(events)) video.removeEventListener(name, fn);
          visibility.destroy();
          video.remove();
          videoEl = null;
          pendingPlay = null;
          if (shared) inlinePlayback.release = null;
        };
        if (shared) inlinePlayback.release = release;
      }
      videoEl.loop = !!src;
      videoEl.preload = active ? 'auto' : 'metadata';
      videoEl.muted = !active || isMuted;
      if (src && videoEl.getAttribute('src') !== src) videoEl.src = src;
    }
    update(options);
    return { update, destroy: () => release?.() };
  }

  // Closing a modal must respect an intentional pause on the underlying clip.
  $: if (suspended && videoEl) videoEl.pause();

  function followVisibility(video) {
    function sync() {
      if (suspended || document.hidden) {
        visit?.stop(video);
        cancelStall();
        video.pause();
      } else tryAutoplay(video);
    }
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pagehide', endVisit);
    window.addEventListener('pageshow', startVisit);
    return {
      destroy() {
        document.removeEventListener('visibilitychange', sync);
        window.removeEventListener('pagehide', endVisit);
        window.removeEventListener('pageshow', startVisit);
        video.pause();
        video.removeAttribute('src');
        video.load();
      },
    };
  }

  function triggerTapFlash() {
    tapFlash = false;
    if (tapFlashTimer) clearTimeout(tapFlashTimer);
    // force re-render then re-enable to restart animation
    requestAnimationFrame(() => {
      tapFlash = true;
      tapFlashTimer = setTimeout(() => { tapFlash = false; }, 600);
    });
  }

  function onVideoClick(e) {
    e.stopPropagation();
    if (!videoEl) return;
    triggerTapFlash();
    if (videoEl.paused) {
      userPaused = false;
      tryAutoplay(videoEl);
    } else {
      userPaused = true;
      videoEl.pause();
    }
  }

  function seek(e) {
    if (!videoEl || !Number.isFinite(videoEl.duration)) return;
    visit?.stop(videoEl);
    restorePosition = 0;
    progressPct = e.currentTarget.valueAsNumber;
    videoEl.currentTime = progressPct * videoEl.duration / 100;
  }

  // When isActive goes false, stop progress animation and reset per-activation flags
  $: if (!isActive) {
    cancelStall();
    restorePosition = 0;
    stopProgress();
    progressPct = 0;
    isPaused = true;
    userPaused = false;
    mediaError = false;
    isBuffering = false;
    if (videoEl) {
      videoEl.pause();
    }
    detachHls();
  }

  // Attach HLS only when videoSrc changes (fixes iOS Safari 15fps infinite restart loop),
  // and kick direct MP4 autoplay ONLY if the user has not explicitly paused.
  afterUpdate(() => {
    if (isActive && videoEl && videoSrc && isHlsUrl(videoSrc) && attachedHlsSrc !== videoSrc && !mediaError) {
      attachHls(videoEl, videoSrc);
    }
    if (isActive && videoEl && isDirect && !isHlsUrl(videoSrc)) tryAutoplay(videoEl);
  });

  onDestroy(() => {
    endVisit();
    cancelStall();
    stopProgress();
    detachHls();
    if (tapFlashTimer) clearTimeout(tapFlashTimer);
    if (embedTimer) clearTimeout(embedTimer);
    if (typeof window !== 'undefined') window.removeEventListener('message', onYouTubeMessage);
  });

  // Get a modified embed with mute/autoplay params reflecting current state.
  // isMuted is passed explicitly so Svelte tracks it as a reactive dependency.
  function getEmbedWithMute(raw, muted) {
    if (!raw) return '';
    let e = processEmbed(raw);
    // For YouTube: ensure autoplay=1 and correct mute state
    if (e.includes('youtube.com/embed/')) {
      e = setEmbedSrcParam(e, 'autoplay', '1');
      e = setEmbedSrcParam(e, 'mute', muted ? '1' : '0');
    }
    // For other embeds that support autoplay param
    if (e.includes('scorebat.com/embed/')) {
      e = setEmbedSrcParam(e, 'autoplay', '1');
    }
    return e;
  }

  $: activeEmbed = isActive ? getEmbedWithMute(effectiveEmbed, isMuted) : '';

  // Extract YouTube watch URL for fallback link
  function getYouTubeWatchUrl(embedHtml, originalUrl) {
    const embedMatch = embedHtml?.match(/youtube\.com\/embed\/([^?"&]+)/);
    if (embedMatch) return `https://www.youtube.com/watch?v=${embedMatch[1]}`;
    if (originalUrl?.includes('youtube.com/watch')) return originalUrl;
    return null;
  }

  $: youtubeWatchUrl = getYouTubeWatchUrl(activeEmbed, url);
  $: isYouTubeEmbed = !!activeEmbed && activeEmbed.includes('youtube.com/embed/');
  $: processedFallback = processEmbed(embedFallback || '');
  $: hasFallbackEmbed = !!processedFallback;
  // Only show "Open on YouTube" overlay when we have no fallback embed AND no
  // way to detect if the YouTube embed actually failed. Previously this fired
  // unconditionally after 3s, covering working embeds with an overlay.
  // Now: only activate the fallback swap (to ScoreBat embed) after 3s — never
  // show the full-screen "Open on YouTube" overlay, just the subtle corner link.
  $: showExternalYoutubeFallback = false;

  // Report an embed-blocked video to the server so the highlight-cleaner can mark it dead.
  let reportedVideoIds = new Set();
  function reportEmbedBlocked(videoId) {
    if (!videoId || reportedVideoIds.has(videoId)) return;
    reportedVideoIds.add(videoId);
    fetch('/api/video-proxy/report-embed-blocked', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoId, highlightId }),
    }).catch(() => {});
  }

  // Listen for YouTube IFrame Player API error messages via postMessage.
  // Error 150 = content owner has blocked playback on this domain.
  // Error 101 = video owner disallows embedded playback.
  function onYouTubeMessage(event) {
    if (!event.origin.includes('youtube.com')) return;
    try {
      const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      if (data?.event === 'onError' && (data.info === 150 || data.info === 101)) {
        embedFailed = true;
        const videoId = activeEmbed?.match(/youtube\.com\/embed\/([^?"&]+)/)?.[1];
        reportEmbedBlocked(videoId);
      }
    } catch {}
  }

  // When a YouTube embed becomes active, listen for error messages (101/150 = blocked by content owner).
  $: if (isActive && isYouTubeEmbed) {
    embedFailed = false;
    fallbackActive = false;
    if (tapFlashTimer) clearTimeout(tapFlashTimer);
    if (embedTimer) clearTimeout(embedTimer);
    if (typeof window !== 'undefined') window.addEventListener('message', onYouTubeMessage);
  } else {
    if (embedTimer) { clearTimeout(embedTimer); embedTimer = null; }
    if (typeof window !== 'undefined') window.removeEventListener('message', onYouTubeMessage);
    embedFailed = false;
    fallbackActive = false;
  }

  // When YouTube blocks the embed and a fallback is available, activate it
  $: if (embedFailed && hasFallbackEmbed && !fallbackActive) {
    fallbackActive = true;
  }

  $: activeFallbackEmbed = (isActive && fallbackActive) ? getEmbedWithMute(embedFallback, isMuted) : '';
</script>

<!-- Video container -->
<div class="card-video" class:active={isActive}>
  {#if isActive && isResolving}
    <div class="video-resolving" aria-hidden="true">
      <div class="video-resolving-pulse"></div>
    </div>
  {/if}
  {#if isStuck}
    <!-- svelte-ignore a11y-no-static-element-interactions -->
    <div class="video-retry" on:click={retryResolution}>
      <div class="video-retry-inner">
        <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
        <span>Tap to retry</span>
      </div>
    </div>
  {/if}
  {#if isActive || (shouldPreload && plan?.preload && isDirect && nativeVideoSrc)}
    {#if showExternalYoutubeFallback}
      <a class="external-video-link" href={youtubeWatchUrl} target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
        <span>Open on YouTube</span>
      </a>
    {:else if processedEmbed}
      {#if fallbackActive && hasFallbackEmbed}
        <!-- ScoreBat fallback (YouTube geo-restricted/unavailable) -->
        <div>{@html activeFallbackEmbed}</div>
      {:else}
        <!-- Iframe embed (YouTube, Scorebat, Reddit, etc.) -->
        <!-- svelte-ignore a11y-no-static-element-interactions -->
        <div>{@html activeEmbed}</div>
        <!-- Preload ScoreBat fallback offscreen so swap is instant -->
        {#if hasFallbackEmbed && isYouTubeEmbed && !fallbackActive}
          <div class="fallback-preload" aria-hidden="true">{@html getEmbedWithMute(embedFallback, true)}</div>
        {/if}
      {/if}
      {#if embedFailed && !fallbackActive && youtubeWatchUrl && !hasFallbackEmbed}
        <div class="embed-fallback-actions">
          <a class="embed-fallback" href={youtubeWatchUrl} target="_blank" rel="noopener noreferrer">
            <span>Watch on YouTube</span>
          </a>
        </div>
      {/if}
    {:else if isDirect && activeUrl}
      <div use:mountPlayer={{ src: nativeVideoSrc, active: isActive }}></div>
      <!-- Buffering spinner -->
      {#if mediaError}
        <button class="video-retry" on:click={retryVideo}>Tap to retry</button>
      {:else if isBuffering}
        <div class="video-buffering" aria-hidden="true">
          <div class="video-buffering-spinner"></div>
        </div>
      {/if}
      <!-- Paused indicator: always visible when paused, tap flash on interaction -->
      <!-- svelte-ignore a11y-no-static-element-interactions -->
      <div
        class="video-tap-overlay"
        class:paused={isPaused && !mediaError && !isBuffering}
        class:flash={tapFlash}
        on:click={onVideoClick}
      >
        <div class="video-tap-icon">
          {#if isPaused}
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
          {:else}
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
          {/if}
        </div>
      </div>
    {:else if isExternalLink}
      <!-- External link — open in new tab -->
      <a class="external-video-link" href={activeUrl} target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
        <span>Watch on {new URL(activeUrl).hostname.replace('www.', '')}</span>
      </a>
    {/if}
  {/if}
</div>

{#if isActive && isDirect && activeUrl}
  <input
    class="video-progress"
    type="range"
    aria-label="Seek video"
    min="0"
    max="100"
    step="0.1"
    value={progressPct}
    style="--progress: {progressPct}%"
    on:input={seek}
  />
{/if}

<style>
  .external-video-link {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    color: rgba(255, 255, 255, 0.8);
    text-decoration: none;
    background: rgba(0, 0, 0, 0.5);
    z-index: 5;
  }
  .external-video-link span {
    font-size: 0.85rem;
    font-weight: 500;
    opacity: 0.7;
  }
  .embed-fallback-actions {
    position: absolute;
    bottom: 0.75rem;
    right: 0.75rem;
    z-index: 10;
    pointer-events: auto;
  }
  .embed-fallback {
    display: inline-block;
    padding: 0.4rem 0.75rem;
    background: rgba(0, 0, 0, 0.7);
    color: rgba(255, 255, 255, 0.9);
    text-decoration: none;
    border-radius: 0.375rem;
    font-size: 0.75rem;
    font-weight: 500;
    cursor: pointer;
  }
  .fallback-preload {
    position: absolute;
    inset: 0;
    opacity: 0;
    pointer-events: none;
    z-index: -1;
  }

  .video-resolving {
    position: absolute;
    inset: 0;
    z-index: 2;
    background: #0a0a0b;
    overflow: hidden;
  }

  .video-resolving-pulse {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(ellipse at 30% 30%, rgba(59, 130, 246, 0.12) 0%, transparent 60%),
      radial-gradient(ellipse at 70% 70%, rgba(139, 92, 246, 0.09) 0%, transparent 60%);
    animation: resolving-breathe 2s ease-in-out infinite;
  }

  @keyframes resolving-breathe {
    0%, 100% { opacity: 0.5; }
    50% { opacity: 1; }
  }

  .video-retry {
    width: 100%;
    color: white;
    border: 0;
    position: absolute;
    inset: 0;
    z-index: 3;
    background: #0a0a0b;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .video-retry-inner {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    color: rgba(255, 255, 255, 0.55);
    font-size: 0.8rem;
    font-weight: 500;
    letter-spacing: 0.03em;
  }

  .video-retry-inner svg {
    opacity: 0.55;
  }

  .video-retry:active .video-retry-inner {
    opacity: 0.7;
  }

  .video-buffering {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 5;
    pointer-events: none;
  }

  .video-buffering-spinner {
    width: 40px;
    height: 40px;
    border-radius: 50%;
    border: 3px solid rgba(255, 255, 255, 0.2);
    border-top-color: rgba(255, 255, 255, 0.85);
    animation: spin 0.75s linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  .video-tap-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 4;
    pointer-events: none;
  }

  .video-tap-overlay.paused {
    pointer-events: auto;
  }

  .video-tap-icon {
    width: 64px;
    height: 64px;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
    display: flex;
    align-items: center;
    justify-content: center;
    color: rgba(255, 255, 255, 0.92);
    opacity: 0;
    transform: scale(0.85);
    transition: opacity 0.2s ease, transform 0.2s ease;
    pointer-events: none;
  }

  .video-tap-icon svg {
    width: 30px;
    height: 30px;
    fill: currentColor;
  }

  /* Always show play icon when paused */
  .video-tap-overlay.paused .video-tap-icon {
    opacity: 1;
    transform: scale(1);
  }

  /* Brief flash on tap (play or pause) */
  .video-tap-overlay.flash .video-tap-icon {
    opacity: 1;
    transform: scale(1);
    animation: tap-flash 0.55s ease forwards;
  }

  @keyframes tap-flash {
    0%   { opacity: 1; transform: scale(1.1); }
    40%  { opacity: 1; transform: scale(1); }
    100% { opacity: 0; transform: scale(0.9); }
  }
</style>
