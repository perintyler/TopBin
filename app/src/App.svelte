<script>
  import { onMount } from 'svelte';
  import { learn, topics } from './lib/taste.js';
  import Feed from './components/Feed.svelte';
  import StatsOverlay from './components/StatsOverlay.svelte';

  import AdminPanel from './components/AdminPanel.svelte';
  import NarrativeOverlay from './components/NarrativeOverlay.svelte';
  import SettingsPage from './components/SettingsPage.svelte';
  import LeaguesPage from './components/LeaguesPage.svelte';
  import { track } from '@topbin/observability';

  // App state
  let highlights = [];
  let currentIndex = 0;
  let isMuted = true;
  let isLoading = true;
  let error = false;
  let teamLogos = {};
  let isDeveloper = false;

  // Feed buffer — prefetch ahead
  const PREFETCH_AHEAD = 4;
  let fetching = false;
  let feedExhausted = false;
  let nextFailed = false;
  let guest = true;
  let replay = false;
  let widen = false;
  let missingShare = false;
  let copied = false;
  let weights = new Map();
  let follows = [];
  let tasteKey = 'topbin:taste:guest';
  function loadTaste(key) {
    tasteKey = 'topbin:taste:' + key;
    weights = new Map();
    follows = [];
    if (freshMode) return;
    try {
      const saved = JSON.parse(localStorage.getItem(tasteKey));
      if (saved) {
        weights = new Map(saved.weights);
        follows = Array.isArray(saved.follows) ? saved.follows : [];
      }
    } catch {}
  }
  function saveTaste() {
    if (freshMode) return;
    try { localStorage.setItem(tasteKey, JSON.stringify({ weights: [...weights], follows })); } catch {}
  }
  function resetTaste() {
    weights = new Map();
    follows = [];
    saveTaste();
  }
  function toggleFollow({ detail }) {
    follows = follows.includes(detail) ? follows.filter(t => t !== detail) : [detail, ...follows].slice(0, 16);
    saveTaste();
  }
  function engagement({ detail }) {
    if (isShareRoute || freshMode) return;
    weights = learn(weights, detail.highlight, detail);
    saveTaste();
    if (!guest && !detail.vote) track('play:engagement', {
      seconds: detail.seconds, completion: detail.completion, rewatches: detail.rewatches,
      play_type: detail.highlight.playType, league: detail.highlight.leagueCode
    });
  }
  function restart(showAll = false) {
    if (fetching) return;
    currentIndex = 0;
    highlights = [];
    widen = showAll;
    replay = feedExhausted = error = nextFailed = false;
    isLoading = true;
    updateRoute({ slug: '' });
    fetchBatch();
  }

  // Deep link token from URL
  const initialRoute = parseRoute();
  let deepLinkSlug = initialRoute.slug;
  let isShareRoute = initialRoute.isShare;

  // Admin panel route
  let isAdminRoute = window.location.pathname === '/admin';

  // Settings routes
  let isLeaguesRoute = window.location.pathname === '/settings/leagues';

  // Settings overlay state
  let settingsOpen = false;

  // Fresh eyes mode (developer preview as new user)
  let freshMode = document.cookie.split('; ').some(c => c === 'topbin_fresh=1');

  // Stats overlay state
  let statsOpen = false;
  let statsPanelMode = null; // 'events' | 'stats'
  let statsHighlight = null;
  let statsActiveCardIdx = null;

  // Settings state
  let selectedLeagues = [];

  // Narrative overlay state
  let narrativeOpen = false;
  let narrativeData = null;
  let loadingNarrative = false;


  // Ambient paused state
  let ambientPaused = false;

  // Delayed share CTA — show after 4s so recipient can watch the video first
  let shareCtaVisible = false;
  $: if (isShareRoute && highlights.length > 0 && !shareCtaVisible) {
    shareCtaVisible = true;
  }

  function parseRoute() {
    const path = window.location.pathname.replace(/^\/+/, '');
    const parts = path.split('/').filter(Boolean);
    if (parts[0] === 'highlights' && parts[1]) {
      const isShare = parts[2] === 'share';
      const panel = !isShare && (parts[2] === 'stats' || parts[2] === 'events') ? parts[2] : null;
      return { slug: parts[1], panel, isShare };
    }
    return { slug: '', panel: null, isShare: false };
  }

  function updateRoute(opts) {
    const route = parseRoute();
    const slug = opts.slug !== undefined ? opts.slug : route.slug;
    const panel = opts.panel !== undefined ? opts.panel : route.panel;
    const share = opts.share !== undefined ? opts.share : route.isShare;
    let url = '/';
    if (slug) url += 'highlights/' + slug;
    if (slug && share) url += '/share';
    if (slug && panel && !share) url += '/' + panel;
    history.replaceState(null, '', url);
  }

  async function fetchBatch() {
    if (fetching || feedExhausted) return;
    fetching = true;
    try {
      const params = new URLSearchParams();
      if (freshMode) params.set('fresh', '1');
      const hints = new Map([...follows.map(key => [key, 5]), ...[...weights].filter(([k]) => !follows.includes(k))]);
      if (hints.size) params.set('taste', JSON.stringify([...hints].map(([k,v]) => [k,+v.toFixed(2)])));
      if (replay) params.set('replay','1');
      if (widen) params.set('widen','1');
      if (highlights.length) params.set('exclude', highlights.flatMap(h => [h.id, ...(h.alternateIds || [])]).slice(-300).join(','));
      const res = await fetch('/api/feed/batch?' + params);
      if (res.status === 401) { window.location.href = '/auth/login'; return; }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      replay = data.bucket === 'plays-replay';
      nextFailed = false;
      if (!data.highlights || data.highlights.length === 0) {
        feedExhausted = true;
        isLoading = false;
        return;
      }
      const existingIds = new Set(highlights.flatMap(h => [h.id, ...(h.alternateIds || [])]));
      const fresh = data.highlights.filter(h => !existingIds.has(h.id));
      if (!fresh.length) feedExhausted = true;
      if (fresh.length > 0) {
        highlights = [...highlights, ...fresh];
      }
      isLoading = false;
      error = false;
    } catch (err) {
      nextFailed = highlights.length > 0;
      if (highlights.length === 0) {
        isLoading = false;
        error = true;
      }
    } finally {
      fetching = false;
    }
  }

  async function fetchBySlug(slug) {
    try {
      const res = await fetch('/api/feed/by-slug/' + encodeURIComponent(slug));
      if (res.status === 401) { window.location.href = '/auth/login'; return; }
      if (!res.ok) return;
      const data = await res.json();
      if (data.highlight) {
        highlights = [data.highlight, ...highlights];
      }
    } catch {}
  }

  async function fetchSharedHighlight(slug) {
    try {
      const res = await fetch('/api/feed/share/' + encodeURIComponent(slug));
      missingShare = res.status === 404;
      if (!res.ok) return;
      const data = await res.json();
      if (data.highlight) {
        highlights = [data.highlight];
      }
    } catch {}
  }

  async function retryInitial() {
    error = false;
    isLoading = true;
    if (isShareRoute) await fetchSharedHighlight(deepLinkSlug);
    else await fillBuffer();
    isLoading = false;
    error = !highlights.length && !feedExhausted;
  }

  async function fillBuffer() {
    if (isShareRoute) return;
    const needed = (currentIndex + PREFETCH_AHEAD + 1) - highlights.length;
    if (needed > 0) {
      await fetchBatch();
    }
  }

  onMount(() => {

    // Load team logos
    fetch('/api/team-logos').then(r => r.json()).then(data => {
      teamLogos = data;
    }).catch(() => {});

    // Load user info (developer flag + league preferences)
    loadTaste('guest');
    const identity = fetch('/api/me').then(r => r.ok ? r.json() : null).then(data => {
      guest = !data?.id;
      if (!guest) loadTaste(data.id);
      if (data?.developer) isDeveloper = true;
      else if (isAdminRoute) window.location.href = '/';
      if (Array.isArray(data?.leagues)) selectedLeagues = data.leagues;
    }).catch(() => {});

    // Load initial highlights: deep link first, then fill buffer
    (async () => {
      if (!isShareRoute) await Promise.race([identity, new Promise(r => setTimeout(r, 450))]);
      if (deepLinkSlug) {
        if (isShareRoute) await fetchSharedHighlight(deepLinkSlug);
        else await fetchBySlug(deepLinkSlug);
      }
      await fillBuffer();
      if (highlights.length === 0) {
        isLoading = false;
        error = true;
      }

      // Restore stats/events panel if URL has /stats or /events
      const restoredPanel = parseRoute().panel;
      if (restoredPanel && highlights.length > 0) {
        statsHighlight = highlights[currentIndex] || highlights[0];
        statsPanelMode = restoredPanel;
        statsOpen = true;
        updateRoute({ panel: restoredPanel });
      }

      isLoading = false;
    })();

    // Clean up legacy localStorage
    try { localStorage.removeItem('footlama_watched'); } catch(e) {}

    // Keyboard nav handled in Feed component, but Escape is global
    function onKeydown(e) {
      if (e.key === 'Escape') {
        if (settingsOpen) { e.preventDefault(); e.stopPropagation(); closeSettings(); }
        else if (statsOpen) { e.preventDefault(); e.stopPropagation(); closeStats(); }
      }
    }
    document.addEventListener('keydown', onKeydown);

    // Autocapture button/link clicks
    function onClickTrack(e) {
      const el = e.target.closest('button, a, [data-track]');
      if (!el) return;
      if (guest) return;
      track(el.dataset.track || el.ariaLabel || el.textContent?.trim().slice(0, 50) || 'unknown');
    }
    document.addEventListener('click', onClickTrack);

    return () => {
      document.removeEventListener('keydown', onKeydown);
      document.removeEventListener('click', onClickTrack);
    };
  });

  // Highlights are already filtered server-side (unwatched, not disliked, playable)
  // Deep link highlight is prepended in onMount via fetchBySlug
  $: windowedItems = highlights;
  $: currentHighlightObj = windowedItems[currentIndex];
  // Event handlers from Feed
  function handleCardVisible(e) {
    const { index, highlight } = e.detail;
    currentIndex = index;
    // Update URL to reflect current highlight
    updateRoute({ slug: highlight.uuid || highlight.matchSlug || '', share: isShareRoute });
    // Close stats immediately if scrolled away from the card that had it open
    if (statsOpen && statsActiveCardIdx !== null && statsActiveCardIdx !== index) {
      statsOpen = false;
      statsPanelMode = null;
      statsHighlight = null;
      statsActiveCardIdx = null;
      if (statsCloseTimer) { clearTimeout(statsCloseTimer); statsCloseTimer = null; }
      updateRoute({ panel: null });
    }
    // Prefetch more highlights as user approaches the end of the buffer
    fillBuffer();
  }


  function handleAmbientPause(e) {
    ambientPaused = e.detail.paused;
  }

  function handleOpenShare(e) {
    const hl = e.detail.highlight;
    const shareUrl = (hl.uuid || hl.matchSlug)
      ? window.location.origin + '/highlights/' + (hl.uuid || hl.matchSlug) + '/share'
      : hl.videoUrl || window.location.href;
    if (navigator.share) navigator.share({ url: shareUrl }).catch(() => {});
    else if (navigator.clipboard) navigator.clipboard.writeText(shareUrl).then(() => {
      copied = true;
      setTimeout(() => copied = false, 1800);
    }).catch(() => window.prompt('Copy link', shareUrl));
    else window.prompt('Copy link', shareUrl);
  }

  function handleToggleStats(e) {
    const { highlight, mode, cardIndex } = e.detail;
    togglePanel(highlight, mode, cardIndex);
  }

  let statsCloseTimer = null;


  function togglePanel(highlight, mode, cardIndex) {
    // If we're in the middle of a close animation, cancel it and switch mode
    if (statsCloseTimer) {
      clearTimeout(statsCloseTimer);
      statsCloseTimer = null;
      statsOpen = true;
      statsPanelMode = mode;
      statsHighlight = highlight;
      statsActiveCardIdx = cardIndex;
      updateRoute({ panel: mode });
      return;
    }

    if (statsOpen) {
      if (statsPanelMode === mode && statsActiveCardIdx === cardIndex) {
        closeStats();
        return;
      }
      statsPanelMode = mode;
      statsHighlight = highlight;
      statsActiveCardIdx = cardIndex;
      updateRoute({ panel: mode });
      return;
    }
    statsOpen = true;
    statsPanelMode = mode;
    statsHighlight = highlight;
    statsActiveCardIdx = cardIndex;
    updateRoute({ panel: mode });
  }

  function closeStats() {
    statsOpen = false;
    updateRoute({ panel: null });
    statsCloseTimer = setTimeout(() => {
      statsPanelMode = null;
      statsHighlight = null;
      statsActiveCardIdx = null;
      statsCloseTimer = null;
    }, 350);
  }


  async function openNarrativeOverlay() {
    if (loadingNarrative) return;

    // Get current highlight
    const currentHighlight = windowedItems[currentIndex];
    if (!currentHighlight) return;

    loadingNarrative = true;

    try {
      // Check if current highlight has a story
      if (currentHighlight.story) {
        narrativeData = {
          narrative: currentHighlight.story.narrative,
          keyMoments: currentHighlight.story.keyMoments || [],
          homeTeam: currentHighlight.homeTeam,
          awayTeam: currentHighlight.awayTeam,
          homeScore: currentHighlight.homeScore,
          awayScore: currentHighlight.awayScore,
          league: currentHighlight.league
        };
        narrativeOpen = true;
        loadingNarrative = false;
      } else {
        // Fetch stories for this highlight
        const res = await fetch('/api/stories');
        if (res.status === 401) {
          loadingNarrative = false;
          window.location.href = '/auth/login';
          return;
        }
        if (!res.ok) {
          loadingNarrative = false;
          return;
        }

        const data = await res.json();
        const highlights = data.highlights || [];

        // Find matching highlight with story
        const highlightWithStory = highlights.find(h =>
          h.homeTeam === currentHighlight.homeTeam &&
          h.awayTeam === currentHighlight.awayTeam
        );

        if (highlightWithStory && highlightWithStory.story) {
          narrativeData = {
            narrative: highlightWithStory.story.narrative,
            keyMoments: highlightWithStory.story.keyMoments || [],
            homeTeam: highlightWithStory.homeTeam,
            awayTeam: highlightWithStory.awayTeam,
            homeScore: highlightWithStory.homeScore,
            awayScore: highlightWithStory.awayScore,
            league: highlightWithStory.league
          };
          narrativeOpen = true;
          loadingNarrative = false;
        } else {
          alert('No story available for this match yet.');
          loadingNarrative = false;
        }
      }
    } catch (err) {
      loadingNarrative = false;
    }
  }

  function closeNarrativeOverlay() {
    narrativeOpen = false;
  }

  function closeSettings() {
    settingsOpen = false;
  }

</script>

{#if isAdminRoute && isDeveloper}
  <AdminPanel />
{:else if isLeaguesRoute}
  <LeaguesPage
    {selectedLeagues}
    on:leaguesChange={(e) => selectedLeagues = e.detail.leagues}
  />
{:else}
  <!-- Ambient background -->
  <div class="ambient" class:paused={ambientPaused} aria-hidden="true">
    <div class="ambient-orb ambient-orb-1"></div>
    <div class="ambient-orb ambient-orb-2"></div>
    <div class="ambient-orb ambient-orb-3"></div>
  </div>

  <!-- App title (top-left) -->
  <a href="https://topbin.live" class="app-title-link" class:hidden-for-overlay={narrativeOpen || statsOpen} class:share-route={isShareRoute} aria-label="topbin.live">
    <svg class="app-title" xmlns="http://www.w3.org/2000/svg" viewBox="0 20 512 170"><defs><linearGradient id="at-sg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#60a5fa"/><stop offset="50%" stop-color="#8b5cf6"/><stop offset="100%" stop-color="#60d5f5"/></linearGradient><linearGradient id="at-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#fb7185"/><stop offset="100%" stop-color="#f43f5e"/></linearGradient><filter id="at-gl" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="8" result="b"/><feComposite in="SourceGraphic" in2="b" operator="over"/></filter></defs><text x="84" y="151" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif" font-weight="800" font-size="94" letter-spacing="-4" fill="url(#at-sg)">topbin</text><circle cx="398" cy="100" r="18" fill="url(#at-bg)" filter="url(#at-gl)"/></svg>
  </a>



  <!-- Stats overlay -->
  <StatsOverlay
    isOpen={statsOpen}
    highlight={statsHighlight}
    view={statsPanelMode}
    on:close={closeStats}
  />

  <!-- Feed -->
  {#if isLoading}
    <div class="feed" role="main">
      <div class="loading-screen">
        <div class="loading-ring" role="status" aria-label="Loading highlights"></div>
        <p class="loading-text">Loading&hellip;</p>
      </div>
    </div>
  {:else if feedExhausted && !highlights.length}
    <div class="feed" role="main">
      <div class="error-screen">
        <p class="error-text">No recent highlights{selectedLeagues.length ? ' in your selected leagues' : ''}. Check back after the next matches.</p>
        <button class="retry-btn" on:click={() => { feedExhausted = false; error = false; isLoading = true; fetchBatch(); }}>Refresh</button>
        {#if selectedLeagues.length && !widen}<button class="retry-btn" on:click={() => restart(true)}>Show all leagues</button>{/if}
        <button class="retry-btn" on:click={() => settingsOpen = true}>Settings</button>
      </div>
    </div>
  {:else if error}
    <div class="feed" role="main">
      <div class="error-screen">
        <div class="error-icon" aria-hidden="true">&#128542;</div>
        <p class="error-text">{missingShare ? 'This clip is no longer available.' : 'Couldn’t load highlights. Try again.'}</p>
        <button class="retry-btn" on:click={retryInitial}>Retry</button>
        {#if isShareRoute}<a class="retry-btn" href="/">Watch other plays</a>{/if}
      </div>
    </div>
  {:else}
    <Feed
      highlights={windowedItems}
      {isMuted}
      {isDeveloper}
      {freshMode}
      {guest}
      on:engagement={engagement}
      isShareMode={isShareRoute}
      statsOpen={statsOpen}
      statsActiveCardIdx={statsActiveCardIdx}
      statsPanelMode={statsPanelMode}
      loadingStory={loadingNarrative}
      storyOpen={narrativeOpen}
      suspended={settingsOpen || narrativeOpen}
      on:cardVisible={handleCardVisible}
      on:muteToggle={() => isMuted = !isMuted}
      on:forcemute={() => isMuted = true}
      on:ambientPause={handleAmbientPause}
      on:openShare={handleOpenShare}
      on:toggleStats={handleToggleStats}
      on:openStory={openNarrativeOverlay}
      on:openSettings={() => settingsOpen = true}
      on:feedScroll={() => { if (statsOpen) closeStats(); }}
    />
  {/if}

  {#if isShareRoute && highlights.length > 0}
    <a class="share-cta" class:visible={shareCtaVisible} href="/">
      Watch more on <span class="share-cta-brand">topbin</span> &rarr;
    </a>
  {/if}

  {#if copied}<div class="feed-notice" role="status">Link copied</div>
  {:else if !isShareRoute && !settingsOpen && !statsOpen && highlights.length && currentIndex === highlights.length - 1 && (feedExhausted || nextFailed)}
    <div class="feed-notice" role="status">
      {#if nextFailed}
        Couldn’t load more
        <button disabled={fetching} on:click={fetchBatch}>Retry</button>
      {:else}
        You’re caught up
        <button on:click={() => restart(widen)}>Replay</button>
        {#if selectedLeagues.length && !widen}<button on:click={() => restart(true)}>All leagues</button>{/if}
      {/if}
    </div>
  {/if}

  <!-- Settings Modal -->
  <SettingsPage
    isOpen={settingsOpen}
    {guest}
    {follows}
    suggestions={currentHighlightObj ? topics(currentHighlightObj) : []}
    on:follow={toggleFollow}
    on:resetTaste={resetTaste}
    {selectedLeagues}
    on:close={closeSettings}
    on:historyCleared={() => { closeSettings(); resetTaste(); restart(); }}
  />

  <!-- Narrative Overlay -->
  {#if narrativeData}
    <NarrativeOverlay
      isOpen={narrativeOpen}
      narrative={narrativeData.narrative}
      homeTeam={narrativeData.homeTeam}
      awayTeam={narrativeData.awayTeam}
      homeScore={narrativeData.homeScore}
      awayScore={narrativeData.awayScore}
      keyMoments={narrativeData.keyMoments}
      league={narrativeData.league}
      on:close={closeNarrativeOverlay}
    />
  {/if}
{/if}

<style>
  .feed-notice {
    position: fixed; top: calc(env(safe-area-inset-top) + 65px); left: 50%; transform: translateX(-50%);
    display: flex; align-items: center; justify-content: center; gap: 8px; width: max-content; max-width: 95vw;
    background: #10111fee; border: 1px solid #ffffff30; border-radius: 24px; padding: 5px 10px; z-index: 29;
    font-size: 13px; font-weight: 600; color: white;
  }
  .feed-notice button { background: #34364f; color: white; border: 0; border-radius: 20px; padding: 12px; }

  .app-title-link {
    transition: opacity 0.3s ease, transform 0.3s ease;
  }
  .app-title-link.share-route {
    top: 18px;
    width: 180px;
  }
  .hidden-for-overlay {
    opacity: 0 !important;
    pointer-events: none !important;
  }
  .share-cta {
    position: fixed;
    bottom: calc(36px + env(safe-area-inset-bottom));
    left: 50%;
    transform: translateX(-50%) translateY(12px);
    z-index: 35;
    padding: 8px 18px;
    border-radius: 20px;
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.1);
    backdrop-filter: blur(16px);
    color: rgba(255, 255, 255, 0.6);
    text-decoration: none;
    font-size: 13px;
    font-weight: 500;
    letter-spacing: 0.01em;
    white-space: nowrap;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.6s ease, transform 0.6s ease;
    -webkit-tap-highlight-color: transparent;
  }
  .share-cta.visible {
    opacity: 1;
    transform: translateX(-50%) translateY(0);
    pointer-events: auto;
  }
  .share-cta:hover {
    background: rgba(255, 255, 255, 0.12);
    color: rgba(255, 255, 255, 0.8);
  }
  .share-cta-brand {
    background: linear-gradient(135deg, #60a5fa, #8b5cf6, #60d5f5);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    font-weight: 700;
  }

  /* Hide all card UI when a fullscreen overlay is open */
  :global(body:has(dialog.fullscreen-modal) .card-actions),
  :global(body:has(dialog.fullscreen-modal) .card-content),
  :global(body:has(dialog.fullscreen-modal) .card-gradient-top),
  :global(body:has(dialog.fullscreen-modal) .card-gradient-bottom),
  :global(body:has(dialog.fullscreen-modal) .card-team-glow) {
    opacity: 0 !important;
    pointer-events: none !important;
    transition: opacity 0.3s ease;
  }
</style>
