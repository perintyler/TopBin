<script>
  import { createEventDispatcher } from 'svelte';

  export let guest = true;
  export let follows = [];
  export let suggestions = [];
  $: interests = [...new Set([...suggestions, ...follows])];
  let reset = false;
  export let isOpen = false;
  export let selectedLeagues = [];

  const dispatch = createEventDispatcher();

  let clearHistoryConfirming = false;
  let clearHistoryLoading = false;
  let clearHistoryDone = false;
  let clearHistoryFailed = false;

  function close() {
    clearHistoryConfirming = false;
    clearHistoryDone = false;
    clearHistoryFailed = false;
    dispatch('close');
  }

  async function onClearHistory() {
    if (!clearHistoryConfirming) {
      clearHistoryConfirming = true;
      return;
    }
    clearHistoryLoading = true;
    clearHistoryFailed = false;
    try {
      const res = await fetch('/api/watched', { method: 'DELETE' });
      if (!res.ok) throw new Error('failed');
      clearHistoryDone = true;
      clearHistoryConfirming = false;
      dispatch('historyCleared');
    } catch {
      clearHistoryFailed = true;
      clearHistoryConfirming = false;
    } finally {
      clearHistoryLoading = false;
    }
  }

  function onCancelClear() {
    clearHistoryConfirming = false;
  }

  function onBackdropClick(e) {
    if (e.target === e.currentTarget) close();
  }

  function openDialog(node) {
    node.showModal();
  }

  function onCancel(e) {
    e.preventDefault();
    close();
  }
</script>

{#if isOpen}
  <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
  <dialog
    class="settings-modal"
    on:click={onBackdropClick}
    on:cancel={onCancel}
    use:openDialog
  >
    <div class="modal-gradient"></div>

    <button class="modal-close-btn" on:click={close} aria-label="Close">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <line x1="18" y1="6" x2="6" y2="18"/>
        <line x1="6" y1="6" x2="18" y2="18"/>
      </svg>
    </button>

    <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
    <div class="modal-content" on:click|stopPropagation>
      <div class="settings-header">
        <span class="settings-title">Settings</span>
      </div>

      <div class="settings-body">
        <div class="taste">
          <strong>More in your feed</strong>
          <p>Choose favorites for your next batch. Your picks and viewing preferences stay in this browser.</p>
          <div class="topics">
            {#each interests as key}
              <button class:chosen={follows.includes(key)} aria-pressed={follows.includes(key)}
                on:click={() => { reset = false; dispatch('follow',key); }}>
                {follows.includes(key) ? '✓' : '+'} {key.split(':')[1]}
              </button>
            {/each}
          </div>
          <button class="clear-profile" on:click={() => { dispatch('resetTaste'); reset = true; }}>
            {reset ? 'Preferences cleared' : 'Reset recommendations'}
          </button>
        </div>
        {#if guest}
          <a class="settings-row" href="/auth/login">
            <span class="settings-row-text"><span class="settings-row-label">Sign in with Google</span>
            <span class="settings-row-hint">Save likes, history and league filters</span></span>
          </a>
        {:else}
        <button class="settings-row" on:click={() => window.location.href = '/settings/leagues'}>
          <div class="settings-row-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"/>
              <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
            </svg>
          </div>
          <div class="settings-row-text">
            <span class="settings-row-label">Select leagues</span>
            <span class="settings-row-hint">
              {selectedLeagues.length === 0 ? 'All leagues' : `${selectedLeagues.length} selected`}
            </span>
          </div>
          <svg class="settings-row-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="9 18 15 12 9 6"/>
          </svg>
        </button>

        {#if clearHistoryFailed}
          <button class="settings-row settings-row-failed" on:click={() => { clearHistoryFailed = false; }} aria-live="polite">
            <div class="settings-row-icon settings-row-icon-danger" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <line x1="12" y1="8" x2="12" y2="12"/>
                <line x1="12" y1="16" x2="12.01" y2="16"/>
              </svg>
            </div>
            <div class="settings-row-text">
              <span class="settings-row-label settings-row-label-danger">Failed — tap to retry</span>
            </div>
          </button>
        {:else if clearHistoryDone}
          <div class="settings-row settings-row-done" aria-live="polite">
            <div class="settings-row-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12"/>
              </svg>
            </div>
            <div class="settings-row-text">
              <span class="settings-row-label">Watch history cleared</span>
            </div>
          </div>
        {:else if clearHistoryConfirming}
          <div class="settings-row settings-row-confirm">
            <div class="settings-row-icon settings-row-icon-danger" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="3 6 5 6 21 6"/>
                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                <path d="M10 11v6M14 11v6"/>
                <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
              </svg>
            </div>
            <div class="settings-row-text">
              <span class="settings-row-label">Are you sure?</span>
              <span class="settings-row-hint">This can't be undone</span>
            </div>
            <div class="confirm-actions">
              <button class="confirm-cancel" on:click={onCancelClear}>Cancel</button>
              <button class="confirm-yes" on:click={onClearHistory} disabled={clearHistoryLoading}>
                {clearHistoryLoading ? '…' : 'Clear'}
              </button>
            </div>
          </div>
        {:else}
          <button class="settings-row settings-row-danger" on:click={onClearHistory}>
            <div class="settings-row-icon settings-row-icon-danger" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="3 6 5 6 21 6"/>
                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                <path d="M10 11v6M14 11v6"/>
                <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
              </svg>
            </div>
            <div class="settings-row-text">
              <span class="settings-row-label">Clear watch history</span>
              <span class="settings-row-hint">Start fresh — reshows all highlights</span>
            </div>
          </button>
        {/if}
        {/if}
      </div>
    </div>
  </dialog>
{/if}

<style>
  .taste { padding: 16px; background: #14141de8; border-radius: 14px; border: 1px solid #ffffff22; color: white; font-size: 15px; }
  .taste p { color: #c2c1ce; font-size: 13px; line-height: 1.4; margin: 6px 0 12px; }
  .topics { display: flex; flex-wrap: wrap; gap: 7px; }
  .taste button { background: #ffffff10; color: white; border: 1px solid #ffffff29; border-radius: 24px; min-height: 42px; padding: 0 13px; font-size: 14px; cursor: pointer; }
  .topics button.chosen { background: #533f91; border-color: #a98afc; }
  .taste .clear-profile { padding: 0; border: none; color: #c1bbfe; background: none; font-size: 13px; }
  a.settings-row { text-decoration: none; box-sizing: border-box; }

  .settings-modal {
    border: none;
    padding: 0;
    margin: 0;
    background: transparent;
    max-width: none;
    max-height: none;
    width: 100%;
    height: 100%;
    outline: none;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    animation: modal-fadeIn 0.3s ease-out;
  }

  .settings-modal::backdrop {
    background: transparent;
  }

  @keyframes modal-fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  .modal-gradient {
    position: absolute;
    inset: 0;
    background:
      linear-gradient(
        to top,
        rgba(0, 0, 0, 0.95) 0%,
        rgba(0, 0, 0, 0.82) 40%,
        rgba(0, 0, 0, 0.5) 70%,
        rgba(0, 0, 0, 0.15) 90%,
        transparent 100%
      );
    pointer-events: none;
  }

  @media (min-width: 769px) {
    .settings-modal {
      align-items: flex-start;
    }

    .modal-gradient {
      background:
        linear-gradient(
          to bottom,
          rgba(0, 0, 0, 0.95) 0%,
          rgba(0, 0, 0, 0.82) 40%,
          rgba(0, 0, 0, 0.5) 70%,
          rgba(0, 0, 0, 0.15) 90%,
          transparent 100%
        ),
        rgba(0, 0, 0, 0.55);
    }
  }

  .modal-close-btn {
    position: fixed;
    top: 12px;
    right: 12px;
    width: 32px;
    height: 32px;
    background: rgba(0, 0, 0, 0.6);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    border: 1px solid rgba(255, 255, 255, 0.15);
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    color: rgba(255, 255, 255, 0.9);
    transition: all 0.2s;
    z-index: 10;
  }

  .modal-close-btn:active {
    background: rgba(0, 0, 0, 0.8);
    transform: scale(0.95);
  }

  @media (min-width: 769px) {
    .modal-close-btn:hover {
      background: rgba(0, 0, 0, 0.8);
      border-color: rgba(255, 255, 255, 0.3);
      transform: scale(1.05);
    }
  }

  .modal-content {
    position: relative;
    width: 100%;
    max-width: 100vw;
    max-height: 100vh;
    max-height: 100dvh;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 8px 20px 32px;
    cursor: default;
    animation: modal-slideUp 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
    -webkit-overflow-scrolling: touch;
  }

  @keyframes modal-slideUp {
    from {
      opacity: 0;
      transform: translateY(50px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @media (min-width: 769px) {
    .modal-content {
      padding: 24px 40px 40px;
      animation: modal-slideDown 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
    }

    @keyframes modal-slideDown {
      from {
        opacity: 0;
        transform: translateY(-50px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }
  }

  .settings-header {
    display: flex;
    align-items: center;
    padding: 12px 0 16px;
  }

  .settings-title {
    font-size: 1rem;
    font-weight: 600;
    color: rgba(255, 255, 255, 0.9);
    letter-spacing: -0.01em;
  }

  .settings-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .settings-row {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 14px 16px;
    border-radius: 12px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    background: rgba(255, 255, 255, 0.08);
    color: rgba(255, 255, 255, 0.9);
    cursor: pointer;
    transition: background 0.15s ease, border-color 0.15s ease;
    -webkit-tap-highlight-color: transparent;
    text-align: left;
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
  }

  .settings-row:active { transform: scale(0.99); }

  @media (min-width: 769px) {
    .settings-row:hover {
      background: rgba(255, 255, 255, 0.12);
      border-color: rgba(255, 255, 255, 0.2);
    }
  }

  .settings-row-icon {
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #60a5fa;
    flex-shrink: 0;
  }
  .settings-row-icon svg { width: 18px; height: 18px; }

  .settings-row-text {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .settings-row-label {
    font-size: 0.85rem;
    font-weight: 500;
    color: rgba(255, 255, 255, 0.9);
  }
  .settings-row-hint {
    font-size: 0.7rem;
    color: rgba(255, 255, 255, 0.45);
  }

  .settings-row-chevron {
    width: 16px;
    height: 16px;
    color: rgba(255, 255, 255, 0.4);
    flex-shrink: 0;
  }

  .settings-row-danger .settings-row-label {
    color: rgba(255, 100, 100, 0.9);
  }

  .settings-row-icon-danger {
    color: rgba(255, 100, 100, 0.8) !important;
  }

  .settings-row-confirm {
    cursor: default;
  }

  .settings-row-done {
    cursor: default;
    border-color: rgba(74, 222, 128, 0.25);
  }

  .settings-row-done .settings-row-icon {
    color: rgba(74, 222, 128, 0.8);
  }

  .settings-row-done .settings-row-label {
    color: rgba(74, 222, 128, 0.9);
  }

  .confirm-actions {
    display: flex;
    gap: 8px;
    flex-shrink: 0;
  }

  .confirm-cancel,
  .confirm-yes {
    padding: 5px 12px;
    border-radius: 8px;
    font-size: 0.78rem;
    font-weight: 500;
    cursor: pointer;
    border: 1px solid transparent;
    transition: background 0.15s ease, opacity 0.15s ease;
    -webkit-tap-highlight-color: transparent;
  }

  .confirm-cancel {
    background: rgba(255, 255, 255, 0.1);
    border-color: rgba(255, 255, 255, 0.15);
    color: rgba(255, 255, 255, 0.7);
  }

  .confirm-cancel:active { opacity: 0.7; }

  .confirm-yes {
    background: rgba(220, 60, 60, 0.4);
    border-color: rgba(220, 60, 60, 0.5);
    color: rgba(255, 180, 180, 1);
  }

  .confirm-yes:active { opacity: 0.7; }
  .confirm-yes:disabled { opacity: 0.5; cursor: default; }

  .settings-row-failed {
    border-color: rgba(220, 60, 60, 0.3);
  }

  .settings-row-label-danger {
    color: rgba(255, 100, 100, 0.9);
  }
</style>
