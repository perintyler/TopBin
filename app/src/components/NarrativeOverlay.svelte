<script>
  import { createEventDispatcher } from 'svelte';
  import { marked } from 'marked';
  import DOMPurify from 'dompurify';
  import FullscreenModal from './FullscreenModal.svelte';

  export let isOpen = false;
  export let narrative = '';
  export let homeTeam = '';
  export let awayTeam = '';
  export let homeScore = null;
  export let awayScore = null;
  export let keyMoments = [];
  export let league = '';

  const dispatch = createEventDispatcher();

  // Configure marked for inline rendering
  marked.setOptions({
    breaks: true,
    gfm: true
  });

  $: narrativeHtml = narrative ? DOMPurify.sanitize(marked.parse(narrative)) : '';
  $: validMoments = (keyMoments || []).filter(m => {
    if (typeof m === 'string') return !m.includes('Unknown scores for') && !m.startsWith("?'");
    return m.minute != null && m.minute !== '?';
  });

  function close() {
    dispatch('close');
  }
</script>

<FullscreenModal {isOpen} on:close={close}>
  <div class="narrative-section">
    <!-- Match info header -->
    <div class="match-header">
      {#if league}
        <div class="league">{league}</div>
      {/if}

      <h1 class="teams" id="narrative-title">
        <span class="team">{homeTeam}</span>
        {#if homeScore != null && awayScore != null}
          <span class="score">{homeScore} – {awayScore}</span>
        {:else}
          <span class="vs">vs</span>
        {/if}
        <span class="team">{awayTeam}</span>
      </h1>
    </div>

    <!-- Narrative text -->
    {#if narrativeHtml}
      <div class="narrative-text">
        {@html narrativeHtml}
      </div>
    {/if}

    <!-- Key moments -->
    {#if validMoments.length > 0}
      <div class="key-moments">
        <h2 class="moments-title">Key Moments</h2>
        {#each validMoments.slice(0, 5) as moment}
          <div class="moment">
            {#if typeof moment === 'string'}
              <span class="moment-text">{moment}</span>
            {:else}
              <span class="moment-time">{moment.minute}'</span>
              <span class="moment-text">{moment.description || moment.text}</span>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </div>
</FullscreenModal>

<style>
  @import url('https://fonts.googleapis.com/css2?family=Quicksand:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,400;0,500;1,400&family=Inter:wght@400;500;600&display=swap');

  .narrative-section {
    max-width: 600px;
    margin: 0 auto;
  }

  .match-header {
    margin-bottom: 16px;
    padding-top: 36px;
  }

  .league {
    font-family: 'Inter', sans-serif;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.6);
    margin-bottom: 6px;
    text-shadow: 0 2px 10px rgba(0, 0, 0, 0.95);
  }

  .teams {
    font-family: 'Playfair Display', serif;
    font-size: 24px;
    font-weight: 400;
    line-height: 1.25;
    color: #ffffff;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    text-shadow: 0 3px 16px rgba(0, 0, 0, 0.95);
  }

  @media (min-width: 769px) {
    .teams {
      font-size: 32px;
      gap: 8px;
    }
    .match-header {
      margin-bottom: 28px;
    }
  }

  .team {
    font-style: italic;
  }

  .score {
    font-family: 'Inter', sans-serif;
    font-size: 20px;
    font-weight: 600;
    font-style: normal;
    color: rgba(255, 255, 255, 0.9);
    letter-spacing: 2px;
  }

  .vs {
    font-family: 'Inter', sans-serif;
    font-size: 12px;
    font-weight: 500;
    font-style: normal;
    letter-spacing: 2px;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.4);
  }

  .narrative-text {
    font-family: 'Quicksand', sans-serif;
    font-size: 13px;
    font-weight: 500;
    line-height: 1.65;
    color: rgba(255, 255, 255, 0.98);
    margin-bottom: 24px;
    text-shadow: 0 1px 4px rgba(0, 0, 0, 0.6);
  }

  @media (min-width: 769px) {
    .narrative-text {
      font-size: 16px;
      line-height: 1.8;
      margin-bottom: 32px;
    }
  }

  /* Markdown elements styling */
  .narrative-text :global(h1),
  .narrative-text :global(h2),
  .narrative-text :global(h3) {
    font-family: 'Quicksand', sans-serif;
    font-weight: 600;
    color: rgba(255, 255, 255, 0.98);
    margin-top: 20px;
    margin-bottom: 12px;
    text-shadow: 0 1px 4px rgba(0, 0, 0, 0.6);
  }

  .narrative-text :global(h1) {
    font-size: 18px;
    margin-top: 0;
  }

  .narrative-text :global(h2) {
    font-size: 16px;
  }

  .narrative-text :global(h3) {
    font-size: 14px;
  }

  @media (min-width: 769px) {
    .narrative-text :global(h1) {
      font-size: 22px;
    }

    .narrative-text :global(h2) {
      font-size: 19px;
    }

    .narrative-text :global(h3) {
      font-size: 17px;
    }
  }

  .narrative-text :global(p) {
    margin-bottom: 16px;
    margin-top: 0;
  }

  .narrative-text :global(p:last-child) {
    margin-bottom: 0;
  }

  .narrative-text :global(strong) {
    font-weight: 700;
    color: rgba(255, 255, 255, 1);
  }

  .narrative-text :global(em) {
    font-style: italic;
  }

  .narrative-text :global(ul),
  .narrative-text :global(ol) {
    margin: 12px 0;
    padding-left: 24px;
  }

  .narrative-text :global(li) {
    margin-bottom: 8px;
  }

  .narrative-text :global(a) {
    color: var(--accent, #3b82f6);
    text-decoration: none;
  }

  .narrative-text :global(a:hover) {
    text-decoration: underline;
  }

  .narrative-text :global(blockquote) {
    margin: 16px 0;
    padding-left: 16px;
    border-left: 3px solid rgba(255, 255, 255, 0.3);
    font-style: italic;
    color: rgba(255, 255, 255, 0.9);
  }

  .key-moments {
    margin-top: 20px;
    padding-top: 20px;
    border-top: 1px solid rgba(255, 255, 255, 0.15);
  }

  .moments-title {
    font-family: 'Inter', sans-serif;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.6);
    margin-bottom: 12px;
    text-shadow: 0 2px 10px rgba(0, 0, 0, 0.95);
  }

  .moment {
    display: flex;
    gap: 10px;
    align-items: baseline;
    margin-bottom: 10px;
    padding: 8px 12px;
    background: rgba(0, 0, 0, 0.5);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    border-left: 2px solid rgba(255, 255, 255, 0.3);
    border-radius: 4px;
  }

  .moment-time {
    font-family: 'Inter', sans-serif;
    font-size: 13px;
    font-weight: 700;
    color: rgba(255, 255, 255, 0.95);
    min-width: 32px;
    text-shadow: 0 2px 10px rgba(0, 0, 0, 0.95);
  }

  .moment-text {
    font-family: 'Inter', sans-serif;
    font-size: 14px;
    font-weight: 400;
    line-height: 1.5;
    color: rgba(255, 255, 255, 0.92);
    flex: 1;
    text-shadow: 0 2px 10px rgba(0, 0, 0, 0.95);
  }
</style>
