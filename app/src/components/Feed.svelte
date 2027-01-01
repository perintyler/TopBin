<script>
  import { setContext, onMount, createEventDispatcher } from 'svelte';
  import HighlightCard from './HighlightCard.svelte';

  export let highlights = [];
  export let isMuted = true;
  export let statsOpen = false;
  export let statsActiveCardIdx = null;
  export let statsPanelMode = null;
  export let loadingStory = false;
  export let suspended = false;
  export let storyOpen = false;
  export let isDeveloper = false;
  export let guest = true;
  export let freshMode = false;
  export let isShareMode = false;

  const dispatch = createEventDispatcher();

  // WebKit grants audible playback to an individual media element. Carry
  // that permission through swipes, even after user activation expires.
  if (/AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium/.test(navigator.userAgent)) {
    setContext('inlinePlayback', { video: document.createElement('video'), release: null });
  }

  let feedEl;
  let currentIndex = 0;
  let wheelCooldown = false;

  // Track active videos and play overlays per card index
  let activeVideoIdx = null;
  let playOverlayVisible = {}; // index -> bool

  function isDirectVideo(url) {
    if (!url) return false;
    return /\.(mp4|webm|ogg|mov|m3u8)(\?|$)/i.test(url);
  }

  function isEmbeddableUrl(url) {
    if (!url) return false;
    return /streamff\.(link|com)\/v\//i.test(url) || /streamain\.com\//i.test(url);
  }

  function isYoutubeUrl(url) {
    if (!url) return false;
    return /youtube\.com\/(?:watch\?.*v=|live\/|shorts\/)|youtu\.be\//i.test(url);
  }

  function canAutoplay(h) {
    return h.videoEmbed || isDirectVideo(h.videoUrl) || isYoutubeUrl(h.videoUrl) || isEmbeddableUrl(h.videoUrl);
  }

  function isPlayable(h) {
    return h.videoEmbed || isDirectVideo(h.videoUrl) || isYoutubeUrl(h.videoUrl) || h.videoUrl;
  }

  function handlePlayRequest(e) {
    const { index, highlight } = e.detail;
    if (activeVideoIdx === index) {
      // Toggle off
      activeVideoIdx = null;
      playOverlayVisible = { ...playOverlayVisible, [index]: false };

      dispatch('ambientPause', { paused: false });
    } else {
      // Stop previous
      if (activeVideoIdx !== null) {
        playOverlayVisible = { ...playOverlayVisible, [activeVideoIdx]: false };
      }
      activeVideoIdx = index;
      playOverlayVisible = { ...playOverlayVisible, [index]: false };

      dispatch('ambientPause', { paused: true });

      // Mark watched
      if (highlight.contentType !== 'play') markWatched(highlight);
    }
  }

  function handleStopVideo(index) {
    if (activeVideoIdx === index) {
      activeVideoIdx = null;

      dispatch('ambientPause', { paused: false });
    }
    playOverlayVisible = { ...playOverlayVisible, [index]: false };
  }

  function handleVideoPlaying(h) {

    dispatch('ambientPause', { paused: true });
  }

  function markWatched(h) {
    if (guest || isShareMode || freshMode) return;
    if (h.watched) return;
    h.watched = true;
    highlights = highlights; // trigger reactivity
    fetch('/api/watched/' + encodeURIComponent(h.id), { method: 'POST', keepalive: true }).catch(() => {});
  }

  function handleEngagement(e) {
    const { highlight, seconds, completion } = e.detail;
    if (seconds >= 5 || completion >= .5) markWatched(highlight);
    dispatch('engagement', e.detail);
  }

  function handleCardShare(e) {
    dispatch('openShare', e.detail);
  }

  function handleCardToggleStats(e) {
    dispatch('toggleStats', e.detail);
  }

  function handleCardLike(e) {
    const { highlight } = e.detail;
    if (guest) {
      highlight.liked = !highlight.liked;
      highlight.disliked = false;
      highlights = highlights;
      dispatch('engagement', { highlight, vote: highlight.liked ? 3 : 0 });
      return;
    }
    fetch('/api/like/' + encodeURIComponent(highlight.id), { method: 'POST' })
      .then(r => r.json())
      .then(data => {
        highlight.liked = data.liked;
        dispatch('engagement', { highlight, vote: data.liked ? 3 : 0 });
        highlights = highlights; // trigger reactivity
      })
      .catch(() => {});
  }

  function handleMuteToggle() {
    dispatch('muteToggle');
  }

  function handleCardDislike(e) {
    const { highlight } = e.detail;
    if (guest) {
      highlight.disliked = !highlight.disliked;
      highlight.liked = false;
      highlights = highlights;
      dispatch('engagement', { highlight, vote: highlight.disliked ? -4 : 0 });
      return;
    }
    fetch('/api/dislike/' + encodeURIComponent(highlight.id), { method: 'POST' })
      .then(r => r.json())
      .then(data => {
        highlight.disliked = data.disliked;
        dispatch('engagement', { highlight, vote: data.disliked ? -4 : 0 });
        highlights = highlights; // trigger reactivity
      })
      .catch(() => {});
  }

  function handleWheel(e) {
    if (!feedEl || wheelCooldown) { e.preventDefault(); return; }
    // Ignore small deltas (trackpad noise)
    if (Math.abs(e.deltaY) < 10) return;

    e.preventDefault();
    wheelCooldown = true;

    const nextIdx = e.deltaY > 0
      ? Math.min(currentIndex + 1, highlights.length - 1)
      : Math.max(currentIndex - 1, 0);

    if (nextIdx !== currentIndex) {
      const card = feedEl.querySelector(`.card[data-idx="${nextIdx}"]`);
      if (card) card.scrollIntoView({ behavior: 'smooth' });
    }

    // Cooldown prevents rapid-fire scroll — lifted once snap animation settles
    setTimeout(() => { wheelCooldown = false; }, 500);
  }

  function handleKeydown(e) {
    if (!feedEl) return;
    // Don't hijack when an input/textarea is focused or overlays are open
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (statsOpen || suspended) return;

    let nextIdx;
    if (e.key === 'ArrowDown' || e.key === 'j') {
      nextIdx = Math.min(currentIndex + 1, highlights.length - 1);
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      nextIdx = Math.max(currentIndex - 1, 0);
    } else {
      return;
    }

    e.preventDefault();
    if (nextIdx !== currentIndex) {
      const card = feedEl.querySelector(`.card[data-idx="${nextIdx}"]`);
      if (card) card.scrollIntoView({ behavior: 'smooth' });
    }
  }

  onMount(() => {
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  });

  // A partial swipe can reveal 40% of two cards before snapping back. Pick
  // one owner from the scroll position instead of racing observer callbacks.
  function trackViewport(node) {
    let frame = null;
    let height = node.clientHeight;
    let initialized = false;

    function syncCard() {
      frame = null;
      if (!node.clientHeight) return;
      if (height !== node.clientHeight) {
        height = node.clientHeight;
        node.scrollTop = currentIndex * height;
      }
      const index = Math.max(0, Math.min(highlights.length - 1, Math.round(node.scrollTop / height)));
      if (initialized && index === currentIndex) return;
      initialized = true;
      currentIndex = index;
      const highlight = highlights[index];
      if (activeVideoIdx !== null) handleStopVideo(activeVideoIdx);
      dispatch('cardVisible', { index, highlight });
      if (canAutoplay(highlight)) {
        activeVideoIdx = index;
        dispatch('ambientPause', { paused: true });
        if (highlight.contentType !== 'play') markWatched(highlight);
      } else if (isPlayable(highlight)) {
        playOverlayVisible = { ...playOverlayVisible, [index]: true };
      }
    }

    function schedule() {
      if (frame === null) frame = requestAnimationFrame(syncCard);
    }

    const resize = new ResizeObserver(schedule);
    resize.observe(node);
    node.addEventListener('scroll', schedule, { passive: true });
    schedule();
    return {
      destroy() {
        node.removeEventListener('scroll', schedule);
        resize.disconnect();
        if (frame !== null) cancelAnimationFrame(frame);
      },
    };
  }

</script>

{#if highlights.length === 0}
  <div class="feed" role="main">
    <div class="empty-screen">
      <div class="empty-icon" aria-hidden="true">&#9917;</div>
      <p class="empty-text">No highlights</p>
    </div>
  </div>
{:else}
  <div
    class="feed"
    role="main"
    bind:this={feedEl}
    use:trackViewport
    on:scroll={() => dispatch('feedScroll')}
    on:touchstart={() => dispatch('feedScroll')}
    on:wheel|nonpassive={handleWheel}
  >
    {#each highlights as highlight, idx (highlight.id || idx)}
      <HighlightCard
        {highlight}
        index={idx}
        nearby={Math.abs(idx - currentIndex) <= 2}
        {suspended}
        isActive={activeVideoIdx === idx}
        shouldPreload={activeVideoIdx !== null && idx === activeVideoIdx + 1}
        {isMuted}
        {isDeveloper}
        {isShareMode}
        showPlayOverlay={playOverlayVisible[idx] || false}
        statsActiveMode={statsActiveCardIdx === idx ? statsPanelMode : null}
        {loadingStory}
        {storyOpen}
        on:play={handlePlayRequest}
        on:stop={() => handleStopVideo(idx)}
        on:share={handleCardShare}
        on:toggleStats={handleCardToggleStats}
        on:openStory
        on:openSettings
        on:like={handleCardLike}
        on:dislike={handleCardDislike}
        on:muteToggle={handleMuteToggle}
        on:forcemute
        on:engagement={handleEngagement}
        on:videoPlaying={() => handleVideoPlaying(highlight)}
      />
    {/each}
  </div>
{/if}
