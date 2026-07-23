<script>
  import { createEventDispatcher } from 'svelte';

  export let isOpen = false;
  export let highlight = null;

  const dispatch = createEventDispatcher();

  let league = '';
  let homeTeam = '';
  let awayTeam = '';
  let matchDate = '';
  let toastVisible = false;

  $: if (!isOpen) {
    league = '';
    homeTeam = '';
    awayTeam = '';
    matchDate = '';
    toastVisible = false;
  }

  function close() {
    dispatch('close');
  }

  function onOverlayClick(e) {
    if (e.target === e.currentTarget) close();
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!highlight) return;
    const metadata = {};
    if (league.trim()) metadata.league = league.trim();
    if (homeTeam.trim()) metadata.homeTeam = homeTeam.trim();
    if (awayTeam.trim()) metadata.awayTeam = awayTeam.trim();
    if (matchDate) metadata.matchDate = matchDate;

    try {
      const r = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ highlightId: highlight.id, metadata })
      });
      const data = await r.json();
      if (data.ok) {
        toastVisible = true;
        setTimeout(() => {
          toastVisible = false;
          close();
        }, 1200);
      }
    } catch(e) {}
  }
</script>

<!-- svelte-ignore a11y-click-events-have-key-events -->
<!-- svelte-ignore a11y-no-static-element-interactions -->
<div class="feedback-overlay" class:open={isOpen} on:click={onOverlayClick}>
  <!-- svelte-ignore a11y-click-events-have-key-events -->
  <!-- svelte-ignore a11y-no-static-element-interactions -->
  <div class="feedback-modal" role="dialog" aria-label="Help identify match" on:click|stopPropagation>
    <div class="feedback-modal-header">
      <span class="feedback-modal-title">Help identify this match</span>
      <button class="feedback-modal-close" aria-label="Close feedback" on:click={close}>&times;</button>
    </div>

    <form class="feedback-form" on:submit={handleSubmit}>
      <label class="feedback-label">
        League
        <input type="text" class="feedback-input" placeholder="e.g. Premier League" autocomplete="off" bind:value={league}>
      </label>
      <label class="feedback-label">
        Home Team
        <input type="text" class="feedback-input" placeholder="e.g. Arsenal" autocomplete="off" bind:value={homeTeam}>
      </label>
      <label class="feedback-label">
        Away Team
        <input type="text" class="feedback-input" placeholder="e.g. Chelsea" autocomplete="off" bind:value={awayTeam}>
      </label>
      <label class="feedback-label">
        Date
        <input type="date" class="feedback-input" bind:value={matchDate}>
      </label>
      <button type="submit" class="feedback-submit">Submit</button>
    </form>

    <div class="feedback-toast" class:visible={toastVisible}>Thanks!</div>
  </div>
</div>
