<script>
  import { createEventDispatcher } from 'svelte';

  export let isOpen = false;
  export let currentHighlight = null;

  const dispatch = createEventDispatcher();

  let reason = '';
  let toastVisible = false;
  let submitting = false;

  $: if (!isOpen) {
    reason = '';
    toastVisible = false;
    submitting = false;
  }

  function close() {
    dispatch('close');
  }

  function onOverlayClick(e) {
    if (e.target === e.currentTarget) close();
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed) return;
    const h = currentHighlight;
    if (!h) return;

    submitting = true;
    try {
      await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ highlightId: h.id, metadata: { type: 'complaint', reason: trimmed } })
      });
      toastVisible = true;
      setTimeout(() => {
        toastVisible = false;
        close();
      }, 1200);
    } catch(e) {
      close();
    } finally {
      submitting = false;
    }
  }
</script>

<!-- svelte-ignore a11y-click-events-have-key-events -->
<!-- svelte-ignore a11y-no-static-element-interactions -->
<div class="complaint-overlay" class:open={isOpen} on:click={onOverlayClick}>
  <!-- svelte-ignore a11y-click-events-have-key-events -->
  <!-- svelte-ignore a11y-no-static-element-interactions -->
  <div class="complaint-modal" role="dialog" aria-label="Report bad video" on:click|stopPropagation>
    <div class="complaint-modal-header">
      <span class="complaint-modal-title">What's wrong with this one?</span>
      <button class="complaint-modal-close" aria-label="Close" on:click={close}>&times;</button>
    </div>

    <form class="complaint-form" on:submit={handleSubmit}>
      <textarea
        class="complaint-input"
        name="reason"
        placeholder="Wrong match, bad quality, not a highlight..."
        rows="3"
        bind:value={reason}
      ></textarea>
      <button type="submit" class="complaint-submit" disabled={submitting}>Complain</button>
    </form>

    <div class="complaint-toast" class:visible={toastVisible}>Noted.</div>
  </div>
</div>
