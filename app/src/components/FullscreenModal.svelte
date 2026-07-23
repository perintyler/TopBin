<script>
  import { createEventDispatcher } from 'svelte';

  export let isOpen = false;
  export let align = 'bottom'; // 'bottom' | 'top'

  const dispatch = createEventDispatcher();

  function close() {
    dispatch('close');
  }

  function openDialog(node) {
    node.showModal();
  }

  function onCancel(e) {
    e.preventDefault();
    close();
  }

  // Distinguish taps from scrolls: set a flag if the content scrolls between
  // pointerdown and pointerup so we never close mid-scroll.
  let didScroll = false;

  function onPointerDown() {
    didScroll = false;
  }

  function onScroll() {
    didScroll = true;
  }

  function onPointerUp(e) {
    if (didScroll) return;
    // Don't close if the tap landed on an interactive element
    if (e.target.closest('button, a, input, select, textarea')) return;
    close();
  }
</script>

{#if isOpen}
  <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
  <dialog
    class="fullscreen-modal"
    class:align-top={align === 'top'}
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
    <div
      class="modal-content"
      on:pointerdown={onPointerDown}
      on:pointerup={onPointerUp}
      on:scroll={onScroll}
    >
      <slot />
    </div>
  </dialog>
{/if}

<style>
  .fullscreen-modal {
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

  .fullscreen-modal::backdrop {
    background: transparent;
  }

  .fullscreen-modal.align-top {
    align-items: flex-start;
  }

  .fullscreen-modal.align-top .modal-gradient {
    background:
      linear-gradient(
        to bottom,
        rgba(0, 0, 0, 0.95) 0%,
        rgba(0, 0, 0, 0.82) 40%,
        rgba(0, 0, 0, 0.5) 70%,
        rgba(0, 0, 0, 0.15) 90%,
        transparent 100%
      );
  }

  .fullscreen-modal.align-top .modal-content {
    animation: modal-slideDown 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
    padding-top: 16px;
    min-height: 100vh;
    min-height: 100dvh;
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
    .fullscreen-modal {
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

    .modal-content {
      padding: 24px 40px 40px;
      animation: modal-slideDown 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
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

  /* Custom scrollbar */
  .modal-content::-webkit-scrollbar {
    width: 4px;
  }

  .modal-content::-webkit-scrollbar-track {
    background: rgba(255, 255, 255, 0.05);
  }

  .modal-content::-webkit-scrollbar-thumb {
    background: rgba(255, 255, 255, 0.3);
    border-radius: 2px;
  }

  .modal-content::-webkit-scrollbar-thumb:hover {
    background: rgba(255, 255, 255, 0.5);
  }
</style>
