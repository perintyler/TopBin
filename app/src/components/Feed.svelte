<script>
  import { onMount, onDestroy, createEventDispatcher, tick } from 'svelte';
  import HighlightCard from './HighlightCard.svelte';

  export let highlights = [];
  export let isMuted = true;
  export let isTouchDevice = false;
  export let deepLinkSlug = '';
  export let statsOpen = false;
  export let statsActiveCardIdx = null;
  export let statsPanelMode = null;
  export let loadingStory = false;
  export let storyOpen = false;
  export let isDeveloper = false;
  export let freshMode = false;
  export let isShareMode = false;

  const dispatch = createEventDispatcher();

  let feedEl;
  let autoplayObserver = null;
  let observedCount = 0;
  let autoplayDelay = null; // setTimeout id (desktop) or rAF id (mobile)
  let autoplayDelayIsMobile = false;
  let hasAutoplayedFirstCard = false;
  let currentIndex = 0;
  let wheelCooldown = false;

  function cancelAutoplayDelay() {
    if (autoplayDelay === null) return;
    if (autoplayDelayIsMobile) cancelAnimationFrame(autoplayDelay);
    else clearTimeout(autoplayDelay);
    autoplayDelay = null;
  }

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

  function isScorebatEmbed(h) {
    return h.videoEmbed && h.videoEmbed.indexOf('scorebat.com') !== -1;
  }

  function isYoutubeUrl(url) {
    if (!url) return false;
    return /youtube\.com\/(?:watch|live)\//i.test(url);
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
      markWatched(highlight);
    }
  }

  function handleStopVideo(index) {
    if (activeVideoIdx === index) {
      activeVideoIdx = null;

      dispatch('ambientPause', { paused: false });
    }
    playOverlayVisible = { ...playOverlayVisible, [index]: false };
  }

  function handleVideoPlaying() {
    dispatch('ambientPause', { paused: true });
  }

  function markWatched(h) {
    if (isShareMode || freshMode) return;
    if (h.watched) return;
    h.watched = true;
    highlights = highlights; // trigger reactivity
    fetch('/api/watched/' + encodeURIComponent(h.id), { method: 'POST' }).catch(() => {});
  }

  function handleCardShare(e) {
    dispatch('openShare', e.detail);
  }

  function handleCardToggleStats(e) {
    dispatch('toggleStats', e.detail);
  }

  function handleCardLike(e) {
    const { highlight } = e.detail;
    fetch('/api/like/' + encodeURIComponent(highlight.id), { method: 'POST' })
      .then(r => r.json())
      .then(data => {
        highlight.liked = data.liked;
        highlights = highlights; // trigger reactivity
      })
      .catch(() => {});
  }

  function handleMuteToggle() {
    dispatch('muteToggle');
  }

  function handleCardDislike(e) {
    const { highlight } = e.detail;
    fetch('/api/dislike/' + encodeURIComponent(highlight.id), { method: 'POST' })
      .then(r => r.json())
      .then(data => {
        highlight.disliked = data.disliked;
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
    if (statsOpen || storyOpen) return;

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
    setupAutoplayObserver();
    window.addEventListener('keydown', handleKeydown);

    // Auto-start first card
    if (!hasAutoplayedFirstCard && highlights.length > 0) {
      hasAutoplayedFirstCard = true;
      const firstH = highlights[0];
      const shouldPlay = deepLinkSlug ? isPlayable(firstH) : canAutoplay(firstH);
      if (firstH && shouldPlay) {
        requestAnimationFrame(() => {
          setTimeout(() => {
            if (activeVideoIdx === null) {
              activeVideoIdx = 0;
        
              dispatch('ambientPause', { paused: true });
              markWatched(firstH);
            }
          }, 400);
        });
      } else if (firstH && isPlayable(firstH)) {
        playOverlayVisible = { ...playOverlayVisible, [0]: true };
      }
    }

    return () => {
      if (autoplayObserver) autoplayObserver.disconnect();
      window.removeEventListener('keydown', handleKeydown);
    };
  });

  // Observe any newly added cards without tearing down the existing observer
  $: if (feedEl && highlights.length > observedCount) {
    tick().then(observeNewCards);
  }

  function setupAutoplayObserver() {
    if (!feedEl) return;
    if (autoplayObserver) {
      autoplayObserver.disconnect();
      autoplayObserver = null;
      observedCount = 0;
    }

    // On mobile the browser chrome (address bar, safe area) can shrink the
  // viewport enough that 60% of a full-height card never intersects. Use a
  // lower threshold on touch devices so autoplay fires reliably.
  const isMobile = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
  const intersectThreshold = isMobile ? 0.4 : 0.6;

  autoplayObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        const card = entry.target;
        const idx = parseInt(card.dataset.idx);
        const h = highlights[idx];
        if (!h) return;

        if (entry.isIntersecting) {
          currentIndex = idx;

          dispatch('cardVisible', { index: idx, highlight: h });

          const shouldAutoplay = canAutoplay(h);
          if (shouldAutoplay) {
            cancelAutoplayDelay();
            // On mobile: activate via rAF to stay within the scroll gesture context.
            // setTimeout breaks iOS Safari's autoplay permission chain.
            // On desktop: small delay to avoid activating on fast scroll-past.
            if (isMobile) {
              autoplayDelayIsMobile = true;
              autoplayDelay = requestAnimationFrame(() => {
                autoplayDelay = null;
                if (activeVideoIdx !== idx) {
                  if (activeVideoIdx !== null) handleStopVideo(activeVideoIdx);
                  activeVideoIdx = idx;
                  dispatch('ambientPause', { paused: true });
                  markWatched(h);
                }
              });
            } else {
              autoplayDelayIsMobile = false;
              autoplayDelay = setTimeout(() => {
                autoplayDelay = null;
                if (activeVideoIdx !== idx) {
                  if (activeVideoIdx !== null) handleStopVideo(activeVideoIdx);
                  activeVideoIdx = idx;
                  dispatch('ambientPause', { paused: true });
                  markWatched(h);
                }
              }, 400);
            }
          } else if (isPlayable(h)) {
            playOverlayVisible = { ...playOverlayVisible, [idx]: true };
          }

        } else {
          // Card left view — cancel any pending autoplay for this card first
          cancelAutoplayDelay();
          if (activeVideoIdx === idx) {
            handleStopVideo(idx);
          }
          playOverlayVisible = { ...playOverlayVisible, [idx]: false };

          // Close stats if this was the stats card
          if (statsOpen && statsActiveCardIdx === idx) {
            dispatch('toggleStats', { highlight: h, mode: statsPanelMode, cardIndex: idx });
          }
        }
      });
    }, {
      root: feedEl,
      threshold: intersectThreshold,
      rootMargin: '0px'
    });

    // Observe all card elements
    const cards = feedEl.querySelectorAll('.card[data-idx]');
    cards.forEach(card => {
      autoplayObserver.observe(card);
    });
    observedCount = cards.length;
  }

  // Observe only cards that haven't been observed yet (appended during infinite scroll)
  function observeNewCards() {
    if (!feedEl) return;
    if (!autoplayObserver) {
      setupAutoplayObserver();
      return;
    }
    const cards = feedEl.querySelectorAll('.card[data-idx]');
    for (let i = observedCount; i < cards.length; i++) {
      autoplayObserver.observe(cards[i]);
    }
    observedCount = cards.length;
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
    on:scroll={() => dispatch('feedScroll')}
    on:touchstart={() => dispatch('feedScroll')}
    on:wheel|nonpassive={handleWheel}
  >
    {#each highlights as highlight, idx (highlight.id || idx)}
      <HighlightCard
        {highlight}
        index={idx}
        isActive={activeVideoIdx === idx}
        shouldPreload={activeVideoIdx !== null && Math.abs(idx - activeVideoIdx) <= 1 && idx !== activeVideoIdx}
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
        on:videoPlaying={handleVideoPlaying}
      />
    {/each}
  </div>
{/if}
