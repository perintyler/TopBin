<script>
  import { createEventDispatcher } from 'svelte';

  export let selectedLeagues = [];

  const dispatch = createEventDispatcher();

  const LEAGUES = [
    { code: 'PL',   name: 'Premier League',      color: '#3d195b' },
    { code: 'CL',   name: 'Champions League',    color: '#1a1f6e' },
    { code: 'EL',   name: 'Europa League',       color: '#c05c00' },
    { code: 'UECL', name: 'Conference League',   color: '#006e3c' },
    { code: 'PD',   name: 'La Liga',             color: '#ee8707' },
    { code: 'BL1',  name: 'Bundesliga',          color: '#d20515' },
    { code: 'SA',   name: 'Serie A',             color: '#00529f' },
    { code: 'FL1',  name: 'Ligue 1',            color: '#091c3e' },
    { code: 'ELC',  name: 'Championship',        color: '#001c58' },
    { code: 'DED',  name: 'Eredivisie',          color: '#e4003a' },
    { code: 'PPL',  name: 'Primeira Liga',       color: '#006600' },
    { code: 'TSL',  name: 'Süper Lig',           color: '#e30a17' },
    { code: 'MLS',  name: 'MLS',                 color: '#002f6c' },
    { code: 'SPL',  name: 'Saudi Pro League',    color: '#006c35' },
    { code: 'BSA',  name: 'Série A',             color: '#009c3b' },
    { code: 'CLI',  name: 'Copa Libertadores',   color: '#003087' },
    { code: 'CSA',  name: 'Copa Sudamericana',   color: '#005ca9' },
    { code: 'LMX',  name: 'Liga MX',             color: '#1a1a1a' },
    { code: 'BL2',  name: '2. Bundesliga',       color: '#8b0000' },
    { code: 'JJL',  name: 'J-League',            color: '#003087' },
    { code: 'ASL',  name: 'Liga Profesional',    color: '#74acdf' },
    { code: 'WC',   name: 'World Cup',           color: '#002868' },
  ];

  // [] means all leagues; initialise draft so all are "checked" visually
  // We store as Set for O(1) toggle — empty means "all selected"
  let draft = selectedLeagues.length === 0
    ? new Set(LEAGUES.map(l => l.code))
    : new Set(selectedLeagues);

  let imgErrors = {};
  let saving = false;
  let saved = false;

  $: allSelected = draft.size === LEAGUES.length;
  $: noneSelected = draft.size === 0;
  $: activeCount = draft.size;

  function toggle(code) {
    const next = new Set(draft);
    if (next.has(code)) {
      next.delete(code);
    } else {
      next.add(code);
    }
    draft = next;
  }

  function selectAll() {
    draft = new Set(LEAGUES.map(l => l.code));
  }

  function deselectAll() {
    draft = new Set();
  }

  async function save() {
    if (saving || noneSelected) return;
    saving = true;
    // Convert back: all selected = [] (no filter), partial = array of codes
    const leagues = allSelected ? [] : [...draft];
    try {
      await fetch('/api/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leagues }),
      });
      dispatch('leaguesChange', { leagues });
      saved = true;
      setTimeout(() => window.history.back(), 800);
    } finally {
      saving = false;
    }
  }

  function onImgError(code) {
    imgErrors = { ...imgErrors, [code]: true };
  }
</script>

<div class="leagues-page">
  <div class="leagues-header">
    <button class="leagues-back" aria-label="Back" on:click={() => window.history.back()}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="15 18 9 12 15 6"/>
      </svg>
    </button>
    <div class="leagues-header-center">
      <span class="leagues-title">Leagues</span>
      <span class="leagues-subtitle">{allSelected ? 'All leagues' : `${activeCount} selected`}</span>
    </div>
    <div class="leagues-bulk-actions">
      <button class="bulk-btn" on:click={deselectAll} disabled={noneSelected}>None</button>
      <button class="bulk-btn" on:click={selectAll} disabled={allSelected}>All</button>
    </div>
  </div>

  <div class="leagues-body">
    <div class="shields-grid" role="group" aria-label="League filters">
      {#each LEAGUES as league (league.code)}
        {@const sel = draft.has(league.code)}
        {@const hasErr = imgErrors[league.code]}
        <button
          class="shield-btn"
          class:selected={sel}
          on:click={() => toggle(league.code)}
          aria-pressed={sel}
          aria-label="{league.name}{sel ? ', selected' : ''}"
          style="--league-color: {league.color}"
        >
          <div class="shield-wrap">
            <div class="shield-glow" aria-hidden="true"></div>
            <div class="shield-logo">
              {#if !hasErr}
                <img
                  src="/assets/leagues/{league.code.toLowerCase()}.png"
                  alt=""
                  loading="lazy"
                  on:error={() => onImgError(league.code)}
                />
              {:else}
                <span class="shield-fallback">{league.code.slice(0, 2)}</span>
              {/if}
            </div>
            {#if sel}
              <div class="shield-check" aria-hidden="true">
                <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                  <polyline points="2 5 4.5 7.5 8 2.5"/>
                </svg>
              </div>
            {/if}
          </div>
          <span class="shield-name">{league.name}</span>
        </button>
      {/each}
    </div>
  </div>

  <div class="leagues-footer">
    <button class="save-btn" class:saved on:click={save} disabled={noneSelected || saving || saved}>
      {#if saved}
        <svg class="save-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="2.5 8 6.5 12 13.5 4"/>
        </svg>
        Saved
      {:else if saving}
        <span class="save-spinner"></span>
        Saving…
      {:else if noneSelected}
        Select at least one league
      {:else}
        Save
      {/if}
    </button>
  </div>
</div>

<style>
  .leagues-page {
    position: fixed;
    inset: 0;
    z-index: 100;
    background: var(--bg-primary);
    display: flex;
    flex-direction: column;
    padding-top: env(safe-area-inset-top, 0px);
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }

  /* ── Header ── */
  .leagues-header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 12px 10px 6px;
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
  }

  .leagues-back {
    width: 38px;
    height: 38px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: none;
    border: none;
    color: var(--text-secondary);
    cursor: pointer;
    border-radius: var(--radius-md);
    flex-shrink: 0;
    transition: background 0.15s ease, color 0.15s ease;
    -webkit-tap-highlight-color: transparent;
  }
  .leagues-back:hover { background: var(--glass); color: var(--text-primary); }
  .leagues-back:active { transform: scale(0.92); }
  .leagues-back svg { width: 20px; height: 20px; }

  .leagues-header-center {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .leagues-title {
    font-size: 0.95rem;
    font-weight: 600;
    color: var(--text-primary);
    letter-spacing: -0.01em;
    line-height: 1.2;
  }

  .leagues-subtitle {
    font-size: 0.7rem;
    color: var(--text-tertiary);
    line-height: 1;
  }

  .leagues-bulk-actions {
    display: flex;
    gap: 4px;
    flex-shrink: 0;
  }

  .bulk-btn {
    padding: 5px 10px;
    border-radius: 20px;
    border: 1px solid var(--border);
    background: var(--glass);
    color: var(--text-secondary);
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
    -webkit-tap-highlight-color: transparent;
  }
  .bulk-btn:hover:not(:disabled) {
    background: var(--glass-hover);
    color: var(--text-primary);
    border-color: rgba(255,255,255,0.2);
  }
  .bulk-btn:active:not(:disabled) { transform: scale(0.94); }
  .bulk-btn:disabled {
    opacity: 0.3;
    cursor: default;
  }

  /* ── Scrollable body ── */
  .leagues-body {
    flex: 1;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 20px 16px 12px;
    scrollbar-width: none;
  }
  .leagues-body::-webkit-scrollbar { display: none; }

  /* ── Shield grid ── */
  .shields-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 16px 8px;
  }

  .shield-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    background: none;
    border: none;
    cursor: pointer;
    padding: 0;
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
  }

  /* Shield container */
  .shield-wrap {
    position: relative;
    width: 64px;
    height: 64px;
    border-radius: 50%;
    background: rgba(255,255,255,0.04);
    border: 2px solid rgba(255,255,255,0.08);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: border-color 0.2s ease, background 0.2s ease, transform 0.15s ease, box-shadow 0.2s ease;
    overflow: visible;
  }

  .shield-btn:active .shield-wrap {
    transform: scale(0.9);
    transition-duration: 0.1s;
  }

  /* Glow behind shield when selected */
  .shield-glow {
    position: absolute;
    inset: -4px;
    border-radius: 50%;
    background: radial-gradient(circle, color-mix(in srgb, var(--league-color) 60%, transparent) 0%, transparent 70%);
    opacity: 0;
    transition: opacity 0.25s ease;
    pointer-events: none;
    z-index: 0;
  }

  .shield-btn.selected .shield-glow {
    opacity: 0.55;
  }

  .shield-btn.selected .shield-wrap {
    border-color: color-mix(in srgb, var(--league-color) 80%, white 20%);
    background: color-mix(in srgb, var(--league-color) 20%, rgba(0,0,0,0.3));
    box-shadow:
      0 0 0 1px color-mix(in srgb, var(--league-color) 40%, transparent),
      0 4px 16px color-mix(in srgb, var(--league-color) 35%, transparent);
  }

  /* Dimmed when not selected */
  .shield-btn:not(.selected) .shield-logo {
    filter: grayscale(0.6) brightness(0.6);
    transition: filter 0.2s ease;
  }
  .shield-btn:not(.selected):hover .shield-logo {
    filter: grayscale(0.2) brightness(0.85);
  }
  .shield-btn.selected .shield-logo {
    filter: none;
    transition: filter 0.2s ease;
  }

  .shield-logo {
    position: relative;
    z-index: 1;
    width: 44px;
    height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .shield-logo img {
    width: 44px;
    height: 44px;
    object-fit: contain;
    border-radius: 2px;
  }

  .shield-fallback {
    font-size: 0.65rem;
    font-weight: 800;
    color: var(--text-tertiary);
    letter-spacing: 0.04em;
  }

  /* Checkmark badge */
  .shield-check {
    position: absolute;
    bottom: -2px;
    right: -2px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--accent);
    border: 2px solid var(--bg-primary);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 2;
    box-shadow: 0 0 6px rgba(59, 130, 246, 0.6);
  }
  .shield-check svg { width: 8px; height: 8px; color: #fff; }

  /* League name */
  .shield-name {
    font-size: 0.6rem;
    font-weight: 500;
    color: var(--text-tertiary);
    text-align: center;
    line-height: 1.25;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    width: 100%;
    max-width: 72px;
    transition: color 0.2s ease;
  }

  .shield-btn.selected .shield-name {
    color: var(--text-primary);
  }

  /* ── Footer ── */
  .leagues-footer {
    padding: 12px 16px 16px;
    flex-shrink: 0;
  }

  .save-btn {
    width: 100%;
    height: 52px;
    border-radius: var(--radius-full);
    border: none;
    background: linear-gradient(135deg, #3b82f6 0%, #6366f1 100%);
    color: #fff;
    font-size: 0.9rem;
    font-weight: 700;
    letter-spacing: 0.01em;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    box-shadow: 0 4px 20px rgba(99, 102, 241, 0.35), 0 1px 0 rgba(255,255,255,0.1) inset;
    transition: box-shadow 0.2s ease, transform 0.15s ease, background 0.3s ease, opacity 0.2s ease;
    -webkit-tap-highlight-color: transparent;
  }
  .save-btn:hover:not(:disabled) {
    box-shadow: 0 6px 28px rgba(99, 102, 241, 0.5), 0 1px 0 rgba(255,255,255,0.12) inset;
    transform: translateY(-1px);
  }
  .save-btn:active:not(:disabled) {
    transform: scale(0.97) translateY(0);
    transition-duration: 0.08s;
  }
  .save-btn:disabled {
    opacity: 0.4;
    cursor: default;
    box-shadow: none;
  }
  .save-btn.saved {
    background: linear-gradient(135deg, #22c55e 0%, #16a34a 100%);
    box-shadow: 0 4px 20px rgba(34, 197, 94, 0.4);
  }

  .save-icon {
    width: 15px;
    height: 15px;
    flex-shrink: 0;
  }

  .save-spinner {
    width: 14px;
    height: 14px;
    border: 2px solid rgba(255,255,255,0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    flex-shrink: 0;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }
</style>
