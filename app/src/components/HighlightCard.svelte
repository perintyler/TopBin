<script>
  import { createEventDispatcher } from 'svelte';
  import VideoPlayer from './VideoPlayer.svelte';

  export let highlight;
  export let index;
  export let nearby = true;
  export let suspended = false;
  export let isActive = false;
  export let shouldPreload = false;
  export let isMuted = true;
  export let showPlayOverlay = false;
  export let isDeveloper = false;
  export let isShareMode = false;
  export let statsActiveMode = null; // null | 'events' | 'stats'
  export let loadingStory = false;
  export let storyOpen = false;

  $: hasEvents = !!(highlight.match?.events?.length > 0);
  $: hasStats = !!(highlight.match?.statistics && Object.keys(highlight.match.statistics).length > 0);

  const dispatch = createEventDispatcher();

  let imgLoaded = false;
  let imgError = false;

  function esc(s) {
    const d = document.createElement('div');
    d.textContent = s || '';
    return d.innerHTML;
  }

  function formatDate(iso) {
    if (!iso) return '';
    try {
      return new Intl.DateTimeFormat('en-US', {
        month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
      }).format(new Date(iso));
    } catch(e) { return ''; }
  }

  function isDirectVideo(url) {
    if (!url) return false;
    return /\.(mp4|webm|ogg|mov)(\?|$)/i.test(url) || /v\.redd\.it\//i.test(url);
  }

  $: isPlay = highlight.contentType === 'play';
  $: caption = (highlight.title || '').replace(/https?:\/\/\S+|#[\p{L}\p{M}\d_]+/gu, '').replace(/\s*\|\s*$/, '').trim();
  $: hasVideo = highlight.videoEmbed || highlight.videoUrl;
  $: score = highlight.homeScore != null && highlight.awayScore != null
    ? `${highlight.homeScore} – ${highlight.awayScore}` : null;

  function onPlay(e) {
    e.stopPropagation();
    dispatch('play', { index, highlight });
  }

  function onShare(e) {
    e.stopPropagation();
    dispatch('share', { highlight });
  }

  function onLike(e) {
    e.stopPropagation();
    dispatch('like', { highlight });
  }

  function onDislike(e) {
    e.stopPropagation();
    dispatch('dislike', { highlight });
  }

  function onMuteToggle(e) {
    e.stopPropagation();
    dispatch('muteToggle');
  }

  function onToggleEvents(e) {
    e.stopPropagation();
    dispatch('toggleStats', { highlight, mode: 'events', cardIndex: index });
  }

  function onToggleStats(e) {
    e.stopPropagation();
    dispatch('toggleStats', { highlight, mode: 'stats', cardIndex: index });
  }

  function onOpenStory(e) {
    e.stopPropagation();
    dispatch('openStory', { highlight });
  }

  function onGear(e) {
    e.stopPropagation();
    dispatch('openSettings');
  }

  let devModalOpen = false;
  let markingDead = false;
  let markedDead = !!highlight.videoDeadManual;

  function onDevOpen(e) {
    e.stopPropagation();
    devModalOpen = true;
  }

  function onDevClose() {
    devModalOpen = false;
  }

  async function onMarkDeadClick(e) {
    e.stopPropagation();
    if (markingDead || markedDead) return;
    markingDead = true;
    try {
      await fetch('/api/admin/mark-dead/' + encodeURIComponent(highlight.id), { method: 'POST' });
      markedDead = true;
    } finally {
      markingDead = false;
    }
  }

  async function onUndoDeadClick(e) {
    e.stopPropagation();
    if (markingDead) return;
    markingDead = true;
    try {
      await fetch('/api/admin/unmark-dead/' + encodeURIComponent(highlight.id), { method: 'POST' });
      markedDead = false;
    } finally {
      markingDead = false;
    }
  }

  function onContentClick(e) {
    // Content area click to toggle play/pause handled by VideoPlayer
    dispatch('contentClick', { index });
  }

  function onVideoPlaying() {
    dispatch('videoPlaying');
  }

  function onVideoStop() {
    dispatch('stop');
  }

  function onImgLoad(e) {
    imgLoaded = true;
  }

  function onImgError(e) {
    imgError = true;
  }
</script>

<div
  class="card"
  class:play-card={isPlay}
  class:share-mode={isShareMode}
  data-idx={index}
  data-id={highlight.id}
  style={highlight.homeTeam ? `--team-color: transparent` : ''}
>
  <!-- Preserve the scroll snap target while releasing distant images and controls. -->
  {#if nearby}
  <!-- Background -->
  <div class="card-bg">
    {#if !imgError && highlight.thumbnailUrl}
      <img
        src={highlight.thumbnailUrl}
        alt=""
        loading={index < 2 ? 'eager' : 'lazy'}
        width="440"
        height="780"
        class:loaded={imgLoaded}
        on:load={onImgLoad}
        on:error={onImgError}
      >
    {:else}
      <div class="card-bg-placeholder" aria-hidden="true">&#9917;</div>
    {/if}
  </div>

  <!-- Gradient overlays -->
  <div class="card-gradient-top"></div>
  <div class="card-gradient-bottom"></div>
  <div class="card-team-glow"></div>

  <!-- Play overlay (tap to play) -->
  {#if hasVideo && showPlayOverlay && !isActive}
    <div
      class="play-overlay visible"
      data-idx={index}
      on:click={onPlay}
    >
      <button class="play-btn" aria-label="Play highlight: {highlight.title}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
      </button>
    </div>
  {/if}

  <!-- Video player -->
  <VideoPlayer
    url={highlight.videoUrl}
    lowUrl={highlight.lowUrl}
    originalUrl={highlight.originalUrl}
    trackEngagement={isPlay}
    on:engagement={e => dispatch('engagement', { highlight, ...e.detail })}
    embed={highlight.videoEmbed}
    embedFallback={highlight.videoEmbedFallback || ''}
    highlightId={highlight.id}
    {isActive}
    {shouldPreload}
    {suspended}
    {isMuted}
    {index}
    on:play={onPlay}
    on:stop={onVideoStop}
    on:playing={onVideoPlaying}
    on:forcemute
  />

  <!-- Card content -->
  <div class="card-content" on:click={onContentClick}>
    <div class="card-match-info"
      aria-label={score ? `Score: ${highlight.homeTeam} ${highlight.homeScore}, ${highlight.awayTeam} ${highlight.awayScore}` : undefined}
    >
      {#if isPlay}
        <div class="play-byline">{highlight.sourceAccount ? '@' + highlight.sourceAccount : 'ESPN'} <span>· {highlight.durationSeconds}s{highlight.playType && highlight.playType !== 'Play' ? ' · ' + highlight.playType : ''}</span></div>
        <div class="play-caption" dir="auto">{caption}</div>
        <div class="play-fixture">{highlight.homeTeam} <strong>{score ?? 'vs'}</strong> {highlight.awayTeam}</div>
        <div class="play-date">{highlight.league} · {formatDate(highlight.matchDate).split(',')[0]}</div>
      {:else}
      <div class="card-league">
        {highlight.league || ''}
      </div>

      {#if score !== null}
        <div class="card-score">
          {highlight.homeScore}<span class="divider" aria-hidden="true">&ndash;</span>{highlight.awayScore}
        </div>
      {/if}

      <div class="card-teams">
        {highlight.homeTeam || ''} <span class="team-vs">vs</span> {highlight.awayTeam || ''}
      </div>

      <div class="card-meta">{formatDate(highlight.matchDate || highlight.publishedAt)}</div>

      {/if}
    </div>

  </div>

  <!-- Top-right: gear / settings + dev button -->
  {#if !isShareMode}
    <div class="card-top-right">
      {#if isDeveloper}
        {#if markedDead}
          <button class="card-gear-btn dead-undo-btn" disabled={markingDead} aria-label="Undo mark dead" on:click={onUndoDeadClick}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.57"/>
            </svg>
          </button>
        {:else}
          <button class="card-gear-btn dead-btn" disabled={markingDead} aria-label="Mark as dead" on:click={onMarkDeadClick}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
            </svg>
          </button>
        {/if}
        <button class="card-gear-btn dev-btn" aria-label="Developer info" on:click={onDevOpen}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="16 18 22 12 16 6"/>
            <polyline points="8 6 2 12 8 18"/>
          </svg>
        </button>
      {/if}
      <button class="card-gear-btn" aria-label="Open settings" on:click={onGear}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="3"/>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
        </svg>
      </button>
    </div>
  {/if}

  <!-- Dev modal -->
  {#if isDeveloper && devModalOpen}
    <dialog class="dev-modal" open on:click|self={onDevClose}>
      <div class="dev-modal-inner">
        <div class="dev-modal-header">
          <span class="dev-modal-title">Dev Info</span>
          <button class="dev-modal-close" aria-label="Close" on:click={onDevClose}>✕</button>
        </div>
        <div class="dev-modal-body">
          <div class="dev-row"><span class="dev-label">Source</span><span class="dev-value">{highlight.source || '—'}</span></div>
          {#if highlight.sourceAccount}
            <div class="dev-row"><span class="dev-label">Account</span><span class="dev-value">@{highlight.sourceAccount}</span></div>
          {/if}
          {#if highlight.videoUrl}
            <div class="dev-row"><span class="dev-label">URL</span><span class="dev-value dev-url">{highlight.videoUrl}</span></div>
          {/if}
          {#if highlight.videoEmbed}
            <div class="dev-row"><span class="dev-label">Embed</span><span class="dev-value dev-url">{highlight.videoEmbed.slice(0, 120)}{highlight.videoEmbed.length > 120 ? '…' : ''}</span></div>
          {/if}
          {#if highlight.contentType}
            <div class="dev-row"><span class="dev-label">Content Type</span><span class="dev-value">{highlight.contentType}</span></div>
          {/if}
          <div class="dev-row"><span class="dev-label">ID</span><span class="dev-value">{highlight.id}</span></div>
        </div>
      </div>
    </dialog>
  {/if}

  <!-- Bottom-center: events / stats / story -->
  {#if !isShareMode && !statsActiveMode && !storyOpen}
    <div class="card-bottom-actions">
      <button
        class="top-action-btn events"
        class:active={statsActiveMode === 'events'}
        class:no-data={!hasEvents}
        aria-label="Match events"
        on:click={onToggleEvents}
      >events</button>

      <button
        class="top-action-btn stats"
        class:active={statsActiveMode === 'stats'}
        class:no-data={!hasStats}
        aria-label="Match statistics"
        on:click={onToggleStats}
      >stats</button>

      {#if highlight.story}
        <button class="top-action-btn story" aria-label="View match story" on:click={onOpenStory} disabled={loadingStory}>
          <span class:loading={loadingStory}>story</span>
        </button>
      {/if}
    </div>
  {/if}

  <!-- Right sidebar actions -->
  <div class="card-actions">
    {#if !isShareMode}
      <button
        class="action-btn"
        class:liked={highlight.liked}
        aria-label="Thumbs up highlight"
        data-action="like"
        on:click={onLike}
      >
        <div class="action-icon" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24"
            fill={highlight.liked ? 'currentColor' : 'none'}
            stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
          >
            <path d="M7 10v12"/>
            <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>
          </svg>
        </div>
        <span class="action-label">{highlight.liked ? 'Liked' : 'Like'}</span>
      </button>

      <button
        class="action-btn"
        class:disliked={highlight.disliked}
        aria-label="Thumbs down highlight"
        data-action="dislike"
        on:click={onDislike}
      >
        <div class="action-icon" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24"
            fill={highlight.disliked ? 'currentColor' : 'none'}
            stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
          >
            <path d="M17 14V2"/>
            <path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>
          </svg>
        </div>
        <span class="action-label">{highlight.disliked ? 'Disliked' : 'Dislike'}</span>
      </button>
    {/if}

    <button
      class="action-btn"
      aria-label="Share highlight"
      data-action="share"
      on:click={onShare}
    >
      <div class="action-icon" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/>
          <polyline points="16 6 12 2 8 6"/>
          <line x1="12" y1="2" x2="12" y2="15"/>
        </svg>
      </div>
      <span class="action-label">Share</span>
    </button>

    <button
      class="action-btn"
      class:unmuted={!isMuted}
      aria-label={isMuted ? 'Unmute video' : 'Mute video'}
      data-action="mute"
      on:click={onMuteToggle}
    >
      <div class="action-icon" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          {#if isMuted}
            <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/>
          {:else}
            <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>
          {/if}
        </svg>
      </div>
      <span class="action-label">{isMuted ? 'Muted' : 'Sound'}</span>
    </button>
  </div>
  {/if}
</div>

<style>
  .card-top-right {
    position: absolute;
    top: calc(4px + var(--safe-top));
    right: calc(6px + env(safe-area-inset-right));
    z-index: 12;
    display: flex;
    flex-direction: row;
    gap: 4px;
  }

  .card-gear-btn {
    position: static;
    width: 44px;
    height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.45);
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 12px;
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    color: rgba(255, 255, 255, 0.65);
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease;
    -webkit-tap-highlight-color: transparent;
  }
  .card-gear-btn svg {
    width: 18px;
    height: 18px;
  }
  .card-gear-btn:hover {
    background: rgba(0, 0, 0, 0.65);
    color: rgba(255, 255, 255, 0.9);
  }
  .card-gear-btn:active {
    transform: scale(0.92);
  }

  .card-bottom-actions {
    position: absolute;
    bottom: calc(32px + var(--safe-bottom));
    left: calc(16px + env(safe-area-inset-left));
    width: fit-content;
    max-width: calc(100% - 86px - env(safe-area-inset-left));
    z-index: 12;
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 8px;
  }

  .top-action-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.52);
    backdrop-filter: blur(18px);
    -webkit-backdrop-filter: blur(18px);
    border: 1px solid rgba(255, 255, 255, 0.13);
    border-radius: 999px;
    min-height: 40px;
    min-width: 0;
    padding: 6px clamp(6px, 3vw, 16px);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.7px;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.72);
    cursor: pointer;
    transition: all 0.18s cubic-bezier(0.4, 0, 0.2, 1);
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
    white-space: nowrap;
    box-shadow: 0 2px 12px rgba(0, 0, 0, 0.35);
  }
  .top-action-btn:active:not(:disabled) {
    transform: scale(0.93);
    transition-duration: 0.08s;
  }
  .top-action-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
  .top-action-btn:focus-visible {
    outline: 2px solid rgba(255, 255, 255, 0.5);
    outline-offset: 2px;
  }
  .top-action-btn.no-data {
    display: none;
  }

  /* Events pill — amber */
  .top-action-btn.events {
    color: rgba(251, 191, 36, 0.9);
    border-color: rgba(251, 191, 36, 0.22);
    background: rgba(251, 191, 36, 0.1);
  }
  .top-action-btn.events:hover:not(:disabled) {
    background: rgba(251, 191, 36, 0.18);
    border-color: rgba(251, 191, 36, 0.38);
    color: rgba(253, 224, 71, 1);
    box-shadow: 0 2px 16px rgba(251, 191, 36, 0.25);
  }
  .top-action-btn.events.active {
    background: rgba(251, 191, 36, 0.22);
    border-color: rgba(251, 191, 36, 0.5);
    color: rgba(253, 224, 71, 1);
    box-shadow: 0 0 18px rgba(251, 191, 36, 0.35);
  }

  /* Stats pill — violet */
  .top-action-btn.stats {
    color: rgba(167, 139, 250, 0.9);
    border-color: rgba(139, 92, 246, 0.22);
    background: rgba(139, 92, 246, 0.1);
  }
  .top-action-btn.stats:hover:not(:disabled) {
    background: rgba(139, 92, 246, 0.18);
    border-color: rgba(139, 92, 246, 0.38);
    color: rgba(216, 180, 254, 1);
    box-shadow: 0 2px 16px rgba(139, 92, 246, 0.25);
  }
  .top-action-btn.stats.active {
    background: rgba(139, 92, 246, 0.22);
    border-color: rgba(139, 92, 246, 0.5);
    color: rgba(216, 180, 254, 1);
    box-shadow: 0 0 18px rgba(139, 92, 246, 0.35);
  }

  /* Story pill — sky blue */
  .top-action-btn.story {
    color: rgba(96, 165, 250, 0.9);
    border-color: rgba(96, 165, 250, 0.22);
    background: rgba(96, 165, 250, 0.1);
  }
  .top-action-btn.story:hover:not(:disabled) {
    background: rgba(96, 165, 250, 0.18);
    border-color: rgba(96, 165, 250, 0.38);
    color: rgba(147, 197, 253, 1);
    box-shadow: 0 2px 16px rgba(96, 165, 250, 0.25);
  }
  .top-action-btn.story span.loading {
    animation: story-pulse 1.5s ease-in-out infinite;
  }
  @keyframes story-pulse {
    0%, 100% { opacity: 0.45; }
    50% { opacity: 1; }
  }

  .content-type-badge {
    display: inline-block;
    margin-left: 6px;
    padding: 1px 6px;
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.5px;
    text-transform: uppercase;
    color: rgba(255, 200, 100, 0.95);
    background: rgba(255, 200, 100, 0.15);
    border: 1px solid rgba(255, 200, 100, 0.25);
    border-radius: 3px;
    vertical-align: middle;
  }

  .dev-btn {
    color: rgba(96, 165, 250, 0.8);
    border-color: rgba(96, 165, 250, 0.2);
  }
  .dev-btn:hover {
    background: rgba(0, 0, 0, 0.65);
    color: rgba(147, 197, 253, 0.95);
  }

  .dev-modal {
    position: absolute;
    inset: 0;
    z-index: 50;
    background: rgba(0, 0, 0, 0.6);
    backdrop-filter: blur(4px);
    border: none;
    padding: 0;
    margin: 0;
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .dev-modal-inner {
    background: rgba(15, 15, 20, 0.95);
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 16px;
    padding: 16px;
    width: calc(100% - 48px);
    max-width: 340px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .dev-modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .dev-modal-title {
    font-size: 13px;
    font-weight: 700;
    color: rgba(96, 165, 250, 0.95);
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .dev-modal-close {
    background: none;
    border: none;
    color: rgba(255, 255, 255, 0.4);
    font-size: 14px;
    cursor: pointer;
    padding: 2px 4px;
    line-height: 1;
  }
  .dev-modal-close:hover {
    color: rgba(255, 255, 255, 0.8);
  }
  .dev-modal-body {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .dev-row {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .dev-label {
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.35);
  }
  .dev-value {
    font-size: 12px;
    color: rgba(255, 255, 255, 0.8);
    font-family: monospace;
    word-break: break-all;
  }
  .dev-url {
    font-size: 10px;
    color: rgba(147, 197, 253, 0.7);
  }
  .dead-btn {
    color: rgba(248, 113, 113, 0.75);
    border-color: rgba(239, 68, 68, 0.2);
  }
  .dead-btn:hover {
    background: rgba(0, 0, 0, 0.65);
    color: rgba(248, 113, 113, 1);
  }
  .dead-undo-btn {
    color: rgba(74, 222, 128, 0.85);
    border-color: rgba(34, 197, 94, 0.25);
  }
  .dead-undo-btn:hover {
    background: rgba(0, 0, 0, 0.65);
    color: rgba(74, 222, 128, 1);
  }

  .action-btn.liked .action-icon {
    background: rgba(239, 68, 68, 0.15);
    border-color: rgba(239, 68, 68, 0.3);
    color: #f87171;
    box-shadow: 0 0 12px rgba(239, 68, 68, 0.2);
  }

  .action-btn.liked .action-label {
    color: #f87171;
  }

  .action-btn.disliked .action-icon {
    background: rgba(139, 92, 246, 0.15);
    border-color: rgba(139, 92, 246, 0.3);
    color: #a78bfa;
    box-shadow: 0 0 12px rgba(139, 92, 246, 0.2);
  }

  .action-btn.disliked .action-label {
    color: #a78bfa;
  }

  .action-btn.unmuted .action-icon {
    background: var(--accent-dim);
    border-color: rgba(59, 130, 246, 0.2);
    color: var(--accent);
  }

  .action-btn.unmuted .action-label {
    color: var(--accent);
  }

</style>
