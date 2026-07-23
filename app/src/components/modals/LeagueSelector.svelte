<script>
  import { createEventDispatcher } from 'svelte';

  export let isOpen = false;
  export let selected = []; // [] means "all leagues"

  const dispatch = createEventDispatcher();

  const LEAGUES = [
    { code: 'PL',   name: 'Premier League' },
    { code: 'CL',   name: 'Champions League' },
    { code: 'EL',   name: 'Europa League' },
    { code: 'UECL', name: 'Conference League' },
    { code: 'PD',   name: 'La Liga' },
    { code: 'BL1',  name: 'Bundesliga' },
    { code: 'SA',   name: 'Serie A' },
    { code: 'FL1',  name: 'Ligue 1' },
    { code: 'ELC',  name: 'Championship' },
    { code: 'DED',  name: 'Eredivisie' },
    { code: 'PPL',  name: 'Primeira Liga' },
    { code: 'TSL',  name: 'Süper Lig' },
    { code: 'MLS',  name: 'MLS' },
    { code: 'SPL',  name: 'Saudi Pro League' },
    { code: 'BSA',  name: 'Série A' },
    { code: 'CLI',  name: 'Copa Libertadores' },
    { code: 'CSA',  name: 'Copa Sudamericana' },
    { code: 'LMX',  name: 'Liga MX' },
    { code: 'BL2',  name: '2. Bundesliga' },
    { code: 'JJL',  name: 'J-League' },
    { code: 'ASL',  name: 'Liga Profesional' },
    { code: 'WC',   name: 'World Cup' },
  ];

  let draft = [];
  let imgErrors = {};

  $: if (isOpen) {
    draft = [...selected];
    imgErrors = {};
  }

  $: allSelected = draft.length === 0;

  $: activeCount = draft.length;

  function isSelected(code) {
    return draft.includes(code);
  }

  function toggle(code) {
    if (draft.includes(code)) {
      draft = draft.filter(c => c !== code);
    } else {
      draft = [...draft, code];
    }
  }

  function selectAll() {
    draft = [];
  }

  function apply() {
    dispatch('change', { leagues: draft });
    dispatch('close');
  }

  function close() {
    dispatch('close');
  }

  function onOverlayClick(e) {
    if (e.target === e.currentTarget) close();
  }

  function onImgError(code) {
    imgErrors = { ...imgErrors, [code]: true };
  }
</script>

<!-- svelte-ignore a11y-click-events-have-key-events -->
<!-- svelte-ignore a11y-no-static-element-interactions -->
<div class="ls-overlay" class:open={isOpen} on:click={onOverlayClick}>
  <!-- svelte-ignore a11y-click-events-have-key-events -->
  <!-- svelte-ignore a11y-no-static-element-interactions -->
  <div class="ls-sheet" role="dialog" aria-label="Select leagues" aria-modal="true" on:click|stopPropagation>

    <!-- Drag handle -->
    <div class="ls-handle" aria-hidden="true"></div>

    <!-- Header -->
    <div class="ls-header">
      <span class="ls-title">Leagues</span>
      <button class="ls-close" aria-label="Close" on:click={close}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <line x1="18" y1="6" x2="6" y2="18"/>
          <line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
      </button>
    </div>

    <!-- Scrollable grid -->
    <div class="ls-scroll">
      <!-- All leagues tile -->
      <button
        class="ls-all"
        class:active={allSelected}
        on:click={selectAll}
        aria-pressed={allSelected}
      >
        <div class="ls-all-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"/>
            <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
          </svg>
        </div>
        <span class="ls-all-label">All leagues</span>
        {#if allSelected}
          <div class="ls-all-check" aria-hidden="true">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
              <polyline points="3 8 6.5 11.5 13 5"/>
            </svg>
          </div>
        {/if}
      </button>

      <!-- League grid -->
      <div class="ls-grid" role="group" aria-label="League filters">
        {#each LEAGUES as league (league.code)}
          {@const sel = isSelected(league.code)}
          {@const hasErr = imgErrors[league.code]}
          <button
            class="ls-tile"
            class:selected={sel}
            on:click={() => toggle(league.code)}
            aria-pressed={sel}
            aria-label="{league.name}{sel ? ', selected' : ''}"
          >
            <div class="ls-tile-logo">
              {#if !hasErr}
                <img
                  src="/assets/leagues/{league.code.toLowerCase()}.png"
                  alt=""
                  loading="lazy"
                  on:error={() => onImgError(league.code)}
                />
              {:else}
                <span class="ls-tile-fallback">{league.code.slice(0, 2)}</span>
              {/if}
            </div>
            <span class="ls-tile-name">{league.name}</span>
            {#if sel}
              <div class="ls-tile-check" aria-hidden="true">
                <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
                  <polyline points="2 6 5 9 10 3"/>
                </svg>
              </div>
            {/if}
          </button>
        {/each}
      </div>
    </div>

    <!-- Footer -->
    <div class="ls-footer">
      <button class="ls-done" on:click={apply} aria-label="Apply league filter">
        {#if activeCount > 0}
          Apply · {activeCount} selected
        {:else}
          Show all leagues
        {/if}
      </button>
    </div>

  </div>
</div>

<style>
  /* Overlay scrim */
  .ls-overlay {
    position: fixed;
    inset: 0;
    z-index: 110;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.28s var(--ease-out);
  }
  .ls-overlay::before {
    content: '';
    position: absolute;
    inset: 0;
    background: rgba(0, 0, 0, 0.65);
  }
  .ls-overlay.open {
    opacity: 1;
    pointer-events: auto;
  }

  /* Bottom sheet */
  .ls-sheet {
    position: relative;
    width: 100%;
    max-width: 480px;
    max-height: 88dvh;
    display: flex;
    flex-direction: column;
    background: rgba(18, 18, 20, 0.98);
    border: 1px solid var(--border);
    border-bottom: none;
    border-radius: var(--radius-xl) var(--radius-xl) 0 0;
    box-shadow: 0 -8px 40px rgba(0, 0, 0, 0.6);
    transform: translateY(100%);
    transition: transform 0.32s var(--ease-out);
    overflow: hidden;
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }
  .ls-overlay.open .ls-sheet {
    transform: translateY(0);
  }

  /* Gradient glow border (top edge only) */
  .ls-sheet::before {
    content: '';
    position: absolute;
    top: -1px; left: -1px; right: -1px;
    height: 2px;
    background: linear-gradient(90deg,
      rgba(96, 165, 250, 0.5),
      rgba(139, 92, 246, 0.4),
      rgba(96, 213, 245, 0.5)
    );
    border-radius: var(--radius-xl) var(--radius-xl) 0 0;
    pointer-events: none;
  }

  /* Drag handle */
  .ls-handle {
    width: 36px;
    height: 4px;
    background: rgba(255, 255, 255, 0.12);
    border-radius: var(--radius-full);
    margin: 10px auto 0;
    flex-shrink: 0;
  }

  /* Header */
  .ls-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 20px 10px;
    flex-shrink: 0;
  }
  .ls-title {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }
  .ls-close {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-md);
    border: none;
    background: rgba(255, 255, 255, 0.06);
    color: var(--text-tertiary);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background 0.15s ease, color 0.15s ease;
    -webkit-tap-highlight-color: transparent;
  }
  .ls-close:hover { background: rgba(255, 255, 255, 0.1); color: var(--text-primary); }
  .ls-close:active { transform: scale(0.92); }
  .ls-close svg { width: 14px; height: 14px; }

  /* Scrollable area */
  .ls-scroll {
    flex: 1;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 4px 16px 8px;
    scrollbar-width: none;
  }
  .ls-scroll::-webkit-scrollbar { display: none; }

  /* All leagues row */
  .ls-all {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 11px 14px;
    margin-bottom: 12px;
    border-radius: var(--radius-lg);
    border: 1px solid var(--border);
    background: var(--glass);
    color: var(--text-secondary);
    cursor: pointer;
    transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    position: relative;
    -webkit-tap-highlight-color: transparent;
    text-align: left;
  }
  .ls-all:hover { background: var(--glass-hover); color: var(--text-primary); }
  .ls-all:active { transform: scale(0.99); }
  .ls-all.active {
    border-color: rgba(59, 130, 246, 0.4);
    background: var(--accent-dim);
    color: var(--text-primary);
  }
  .ls-all-icon {
    width: 30px;
    height: 30px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-tertiary);
    flex-shrink: 0;
  }
  .ls-all.active .ls-all-icon { color: var(--accent); }
  .ls-all-icon svg { width: 18px; height: 18px; }
  .ls-all-label {
    font-size: 0.8rem;
    font-weight: 500;
    flex: 1;
  }
  .ls-all-check {
    width: 20px;
    height: 20px;
    border-radius: var(--radius-full);
    background: var(--accent);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .ls-all-check svg { width: 11px; height: 11px; color: #fff; }

  /* League grid */
  .ls-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }

  /* League tile */
  .ls-tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
    padding: 12px 8px 10px;
    border-radius: var(--radius-lg);
    border: 1px solid var(--border);
    background: var(--glass);
    cursor: pointer;
    position: relative;
    transition: background 0.15s ease, border-color 0.2s ease, transform 0.1s ease;
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
  }
  .ls-tile:hover { background: var(--glass-hover); }
  .ls-tile:active { transform: scale(0.95); }
  .ls-tile.selected {
    border-color: rgba(59, 130, 246, 0.5);
    background: var(--accent-dim);
  }

  .ls-tile-logo {
    width: 44px;
    height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .ls-tile-logo img {
    width: 44px;
    height: 44px;
    object-fit: contain;
    border-radius: 4px;
  }
  .ls-tile-fallback {
    width: 44px;
    height: 44px;
    border-radius: var(--radius-md);
    background: var(--bg-tertiary);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0.6rem;
    font-weight: 700;
    color: var(--text-tertiary);
    letter-spacing: 0.02em;
  }

  .ls-tile-name {
    font-size: 0.6rem;
    font-weight: 500;
    color: var(--text-secondary);
    text-align: center;
    line-height: 1.3;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    width: 100%;
  }
  .ls-tile.selected .ls-tile-name { color: var(--text-primary); }

  /* Selection checkmark badge */
  .ls-tile-check {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 16px;
    height: 16px;
    border-radius: var(--radius-full);
    background: var(--accent);
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 0 6px rgba(59, 130, 246, 0.5);
  }
  .ls-tile-check svg { width: 8px; height: 8px; color: #fff; }

  /* Footer */
  .ls-footer {
    padding: 10px 16px 14px;
    flex-shrink: 0;
    border-top: 1px solid var(--border);
  }
  .ls-done {
    width: 100%;
    height: 48px;
    border-radius: var(--radius-full);
    border: none;
    background: var(--accent);
    color: #fff;
    font-size: 0.85rem;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.15s ease, transform 0.1s ease, box-shadow 0.15s ease;
    -webkit-tap-highlight-color: transparent;
    letter-spacing: -0.01em;
  }
  .ls-done:hover {
    background: var(--accent-hover);
    box-shadow: 0 0 16px rgba(59, 130, 246, 0.35);
  }
  .ls-done:active { transform: scale(0.98); }
</style>
