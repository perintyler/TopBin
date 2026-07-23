<script>
  import { createEventDispatcher } from 'svelte';
  import FullscreenModal from './FullscreenModal.svelte';

  export let isOpen = false;
  export let highlight = null;
  export let view = 'stats'; // 'events' | 'stats'

  const dispatch = createEventDispatcher();

  let matchDetailCache = {};
  let matchData = null;
  let isLoadingDetail = false;

  $: if (isOpen && highlight) {
    loadMatchDetail(highlight);
  }

  $: if (!isOpen) {
    matchData = null;
    isLoadingDetail = false;
  }

  async function loadMatchDetail(h) {
    if (!h) return;

    const date = h.matchDate || (h.publishedAt || '').split('T')[0];
    const cacheKey = h.matchKey || (h.homeTeam + '-' + h.awayTeam + '-' + date);

    if (matchDetailCache[cacheKey]) {
      matchData = matchDetailCache[cacheKey];
      return;
    }

    // Use inline match data from highlights endpoint if available
    if (h.match && (h.match.events || h.match.statistics)) {
      matchDetailCache[cacheKey] = h.match;
      matchData = h.match;
      return;
    }

    // Skip API call for unknown teams
    if (!h.homeTeam || !h.awayTeam || h.homeTeam === 'Unknown' || h.awayTeam === 'Unknown') {
      matchData = null;
      return;
    }

    isLoadingDetail = true;
    matchData = null;

    let url = `/api/match-detail?home=${encodeURIComponent(h.homeTeam)}&away=${encodeURIComponent(h.awayTeam)}&date=${encodeURIComponent(date)}`;
    if (h.matchKey) url += `&matchKey=${encodeURIComponent(h.matchKey)}`;
    if (h.leagueCode) url += `&leagueCode=${encodeURIComponent(h.leagueCode)}`;

    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('not found');
      const data = await res.json();
      matchDetailCache[cacheKey] = data;
      matchData = data;
    } catch(e) {
      matchData = null;
    } finally {
      isLoadingDetail = false;
    }
  }

  function getEventIconClass(ev) {
    if (ev.type === 'goal') return 'goal';
    if (ev.type === 'card') {
      if (ev.detail && ev.detail.toLowerCase().includes('red')) return 'red';
      return 'yellow';
    }
    return 'subst';
  }

  function getEventIcon(ev) {
    if (ev.type === 'goal') return '\u26BD';
    if (ev.type === 'card') {
      if (ev.detail && ev.detail.toLowerCase().includes('red')) return '\uD83D\uDFE5';
      return '\uD83D\uDFE8';
    }
    return '\u21C5';
  }

  function getEventDetail(ev) {
    if (ev.type === 'goal' && ev.assist) return 'Assist: ' + ev.assist;
    if (ev.detail && ev.type === 'goal') {
      const d = ev.detail.toLowerCase();
      if (d.includes('penalty')) return 'Penalty';
      if (d.includes('own')) return 'Own Goal';
    }
    return '';
  }

  function getMinText(ev) {
    if (ev.extraMinute) return ev.minute + '+' + ev.extraMinute + "'";
    return ev.minute + "'";
  }

  function isHomeEvent(ev) {
    return ev.team && homeName && ev.team.toLowerCase() === homeName.toLowerCase();
  }

  // Stats bar data
  const statDefs = [
    { key: 'possession', label: 'Possession', isStr: true },
    { key: 'shotsTotal', label: 'Total Shots' },
    { key: 'shotsOnGoal', label: 'Shots on Target' },
    { key: 'xG', label: 'Expected Goals (xG)', decimal: true },
    { key: 'corners', label: 'Corners' },
    { key: 'fouls', label: 'Fouls' },
    { key: 'offsides', label: 'Offsides' },
    { key: 'passes', label: 'Passes' },
    { key: 'saves', label: 'Saves' },
  ];

  function getStatBars(match) {
    if (!match || !match.statistics) return [];
    const stats = match.statistics;
    return statDefs
      .map(def => {
        const s = stats[def.key];
        if (!s) return null;
        let hVal, aVal, hNum, aNum;
        if (def.isStr) {
          hVal = String(s.home || '0%');
          aVal = String(s.away || '0%');
          hNum = parseFloat(hVal) || 0;
          aNum = parseFloat(aVal) || 0;
        } else {
          hNum = Number(s.home) || 0;
          aNum = Number(s.away) || 0;
          hVal = def.decimal ? hNum.toFixed(2) : String(hNum);
          aVal = def.decimal ? aNum.toFixed(2) : String(aNum);
        }
        const total = hNum + aNum || 1;
        const hPct = (hNum / total * 100).toFixed(1);
        const aPct = (aNum / total * 100).toFixed(1);
        const winner = hNum > aNum ? 'home' : (aNum > hNum ? 'away' : 'draw');
        return { label: def.label, hVal, aVal, hPct, aPct, winner };
      })
      .filter(Boolean);
  }

  $: events = (matchData && matchData.events) || [];
  $: statBars = getStatBars(matchData);
  $: hasStats = statBars.length > 0;
  $: hasEvents = events.length > 0;

  // Score display
  $: homeName = (matchData && matchData.homeTeam) || (highlight && highlight.homeTeam) || '';
  $: awayName = (matchData && matchData.awayTeam) || (highlight && highlight.awayTeam) || '';
  $: homeScore = matchData && matchData.homeScore != null ? matchData.homeScore : (highlight && highlight.homeScore != null ? highlight.homeScore : null);
  $: awayScore = matchData && matchData.awayScore != null ? matchData.awayScore : (highlight && highlight.awayScore != null ? highlight.awayScore : null);
  $: scoreStr = (homeScore !== null && awayScore !== null) ? homeScore + ' \u2013 ' + awayScore : '';

  function close() {
    dispatch('close');
  }
</script>

<FullscreenModal {isOpen} align="top" on:close={close}>
  {#if isOpen && highlight}

    {#if isLoadingDetail}
      <div class="stats-loading">
        <div class="stats-loading-ring"></div>
        <span class="stats-loading-text">Loading&hellip;</span>
      </div>
    {:else if view === 'events'}
      {#if hasEvents}
        <div class="stats-section">
          <!-- Score header -->
          <div class="score-header">
            {#if highlight.league}
              <div class="header-league">{highlight.league}</div>
            {/if}
            <div class="score-row">
              <div class="score-side home">
                <span class="score-digit">{homeScore ?? ''}</span>
                <span class="score-team-name">{homeName}</span>
              </div>
              <div class="score-divider" aria-hidden="true">
                <span class="score-divider-dash">&ndash;</span>
              </div>
              <div class="score-side away">
                <span class="score-digit">{awayScore ?? ''}</span>
                <span class="score-team-name">{awayName}</span>
              </div>
            </div>
            <div class="header-rule" aria-hidden="true"></div>
            <h1 class="modal-title">Match Events</h1>
          </div>
          <div class="events-timeline">
            {#each events as ev, i}
              <div class="event-row" class:is-away={!isHomeEvent(ev)} style="animation-delay:{i * 40}ms">
                <span class="event-min">{getMinText(ev)}</span>
                <div class="event-line">
                  <span class="event-icon {getEventIconClass(ev)}">{getEventIcon(ev)}</span>
                </div>
                <div class="event-body">
                  <div class="event-player">{ev.player || ''}</div>
                  {#if getEventDetail(ev)}
                    <div class="event-detail">{getEventDetail(ev)}</div>
                  {/if}
                  <div class="event-team">{ev.team || ''}</div>
                </div>
              </div>
            {/each}
          </div>
        </div>
      {:else}
        <div class="stats-empty">
          <div class="stats-empty-icon" aria-hidden="true">&#9917;</div>
          <div>No events recorded</div>
          <div class="stats-empty-sub">Event data may not be available for this match</div>
        </div>
      {/if}
    {:else}
      <!-- stats view -->
      {#if hasStats}
        <div class="stats-section">
          <!-- Score header -->
          <div class="score-header">
            {#if highlight.league}
              <div class="header-league">{highlight.league}</div>
            {/if}
            <div class="score-row">
              <div class="score-side home">
                <span class="score-digit">{homeScore ?? ''}</span>
                <span class="score-team-name">{homeName}</span>
              </div>
              <div class="score-divider" aria-hidden="true">
                <span class="score-divider-dash">&ndash;</span>
              </div>
              <div class="score-side away">
                <span class="score-digit">{awayScore ?? ''}</span>
                <span class="score-team-name">{awayName}</span>
              </div>
            </div>
            <div class="header-rule" aria-hidden="true"></div>
            <h1 class="modal-title">Match Stats</h1>
          </div>

          <!-- Team legend -->
          <div class="team-legend">
            <div class="team-legend-item home">
              <span class="team-legend-swatch home"></span>
              <span class="team-legend-name">{homeName}</span>
            </div>
            <div class="team-legend-item away">
              <span class="team-legend-swatch away"></span>
              <span class="team-legend-name">{awayName}</span>
            </div>
          </div>

          <div class="bars-container">
            {#each statBars as bar, i}
              <div class="bar-group" style="animation-delay:{i * 50}ms">
                <span class="bar-label">{bar.label}</span>
                <div class="bar-row">
                  <span class="bar-value home" class:winning={bar.winner === 'home'}>{bar.hVal}</span>
                  <div class="bar-track">
                    <div class="bar-fill-home" style="width:{bar.hPct}%"></div>
                    <div class="bar-fill-away" style="width:{bar.aPct}%"></div>
                  </div>
                  <span class="bar-value away" class:winning={bar.winner === 'away'}>{bar.aVal}</span>
                </div>
              </div>
            {/each}
          </div>
        </div>
      {:else}
        <div class="stats-empty">
          <div class="stats-empty-icon" aria-hidden="true">&#128202;</div>
          <div>No statistics available</div>
          <div class="stats-empty-sub">Statistical data may not be available for this match</div>
        </div>
      {/if}
    {/if}
  {/if}
</FullscreenModal>

<style>
  @import url('https://fonts.googleapis.com/css2?family=Quicksand:wght@400;500;600;700&family=Playfair+Display:ital,wght@1,400;1,500&display=swap');

  /* Section */
  .stats-section {
    padding: 0;
    max-width: 600px;
    margin: 0 auto;
  }

  /* Score header */
  .score-header {
    text-align: center;
    margin-bottom: 24px;
    animation: headerReveal 0.5s cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  @keyframes headerReveal {
    from { opacity: 0; transform: scale(0.96) translateY(-8px); }
    to { opacity: 1; transform: scale(1) translateY(0); }
  }

  .header-league {
    font-family: 'Quicksand', sans-serif;
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.18em;
    color: rgba(96, 165, 250, 0.7);
    margin-bottom: 14px;
  }

  .score-row {
    display: flex;
    align-items: flex-start;
    justify-content: center;
    gap: 0;
  }

  .score-side {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    min-width: 80px;
    flex: 1;
    max-width: 140px;
  }

  .score-digit {
    font-family: 'Quicksand', sans-serif;
    font-size: 2.8rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 1;
    color: #fff;
    text-shadow: 0 0 24px rgba(139, 92, 246, 0.3), 0 2px 8px rgba(0, 0, 0, 0.5);
  }

  .score-team-name {
    font-family: 'Quicksand', sans-serif;
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: rgba(255, 255, 255, 0.5);
    max-width: 120px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .score-divider {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0 6px;
    padding-top: 6px;
  }

  .score-divider-dash {
    font-family: 'Quicksand', sans-serif;
    font-size: 1.2rem;
    font-weight: 400;
    color: rgba(255, 255, 255, 0.2);
    line-height: 1;
  }

  .header-rule {
    width: 48px;
    height: 1px;
    margin: 16px auto 14px;
    background: linear-gradient(90deg, transparent, rgba(139, 92, 246, 0.4), transparent);
  }

  .modal-title {
    font-family: 'Quicksand', sans-serif;
    font-size: 0.92rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.22em;
    color: rgba(255, 255, 255, 0.75);
    margin: 0;
    text-align: center;
    text-shadow: 0 0 16px rgba(139, 92, 246, 0.2);
  }

  @media (min-width: 769px) {
    .score-digit {
      font-size: 3.4rem;
    }

    .score-team-name {
      font-size: 0.75rem;
    }

    .header-league {
      font-size: 11px;
      margin-bottom: 18px;
    }

    .modal-title {
      font-size: 1rem;
    }
  }

  /* Team legend */
  .team-legend {
    display: flex;
    justify-content: center;
    gap: 24px;
    margin-bottom: 20px;
  }

  .team-legend-item {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .team-legend-swatch {
    width: 12px;
    height: 12px;
    border-radius: 3px;
  }

  .team-legend-swatch.home {
    background: linear-gradient(135deg, #3b82f6, #60a5fa);
    box-shadow: 0 0 8px rgba(59, 130, 246, 0.4);
  }

  .team-legend-swatch.away {
    background: linear-gradient(135deg, #8b5cf6, #a78bfa);
    box-shadow: 0 0 8px rgba(139, 92, 246, 0.4);
  }

  .team-legend-name {
    font-family: 'Quicksand', sans-serif;
    font-size: 0.72rem;
    font-weight: 700;
    color: rgba(255, 255, 255, 0.65);
    letter-spacing: 0.01em;
  }

  /* Events timeline */
  .events-timeline {
    position: relative;
  }

  .event-row {
    display: flex;
    align-items: flex-start;
    gap: 0;
    padding: 12px 0;
    font-size: 0.85rem;
    line-height: 1.4;
    animation: eventReveal 0.4s cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  @keyframes eventReveal {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: translateY(0); }
  }

  .event-row + .event-row {
    border-top: 1px solid rgba(255, 255, 255, 0.05);
  }

  .event-min {
    flex-shrink: 0;
    width: 42px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    font-variant-numeric: tabular-nums;
    font-weight: 800;
    color: rgba(255, 255, 255, 0.4);
    font-size: 0.72rem;
    letter-spacing: -0.02em;
  }

  .event-line {
    flex-shrink: 0;
    width: 48px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .event-icon {
    flex-shrink: 0;
    width: 32px;
    height: 32px;
    border-radius: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0.85rem;
  }

  .event-icon.goal {
    background: rgba(34, 197, 94, 0.15);
    box-shadow: 0 0 12px rgba(34, 197, 94, 0.15);
  }

  .event-icon.yellow {
    background: rgba(250, 204, 21, 0.15);
    box-shadow: 0 0 12px rgba(250, 204, 21, 0.1);
  }

  .event-icon.red {
    background: rgba(239, 68, 68, 0.15);
    box-shadow: 0 0 12px rgba(239, 68, 68, 0.15);
  }

  .event-icon.subst {
    background: rgba(96, 165, 250, 0.1);
    box-shadow: 0 0 12px rgba(96, 165, 250, 0.1);
  }

  .event-body {
    flex: 1;
    min-width: 0;
    text-align: right;
  }

  .event-player {
    font-family: 'Quicksand', sans-serif;
    color: rgba(255, 255, 255, 0.92);
    font-weight: 700;
    font-size: 0.82rem;
    text-shadow: 0 1px 4px rgba(0, 0, 0, 0.6);
  }

  .event-detail {
    font-family: 'Quicksand', sans-serif;
    color: rgba(255, 255, 255, 0.4);
    font-size: 0.7rem;
    margin-top: 2px;
    font-weight: 600;
  }

  .event-team {
    font-family: 'Quicksand', sans-serif;
    color: rgba(255, 255, 255, 0.28);
    font-size: 0.65rem;
    font-weight: 700;
    margin-top: 3px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  /* Stat bars */
  .bars-container {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .bar-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    padding: 0 0 14px;
    animation: barReveal 0.5s cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  @keyframes barReveal {
    from { opacity: 0; transform: translateY(6px); }
    to { opacity: 1; transform: translateY(0); }
  }

  .bar-label {
    font-family: 'Quicksand', sans-serif;
    flex-shrink: 0;
    width: 100%;
    text-align: center;
    font-size: 0.62rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: rgba(255, 255, 255, 0.35);
    margin-bottom: 2px;
    order: -1;
  }

  .bar-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 4px 0;
    width: 100%;
  }

  .bar-value {
    font-family: 'Quicksand', sans-serif;
    flex-shrink: 0;
    width: 44px;
    text-align: center;
    font-size: 0.88rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: rgba(255, 255, 255, 0.55);
    text-shadow: 0 1px 4px rgba(0, 0, 0, 0.6);
    transition: color 0.3s ease;
  }

  .bar-value.winning {
    color: #fff;
    font-weight: 800;
  }

  .bar-value.home { text-align: right; }
  .bar-value.away { text-align: left; }

  .bar-track {
    flex: 1;
    display: flex;
    height: 14px;
    border-radius: 7px;
    overflow: hidden;
    gap: 2px;
    background: rgba(255, 255, 255, 0.05);
  }

  .bar-fill-home {
    height: 100%;
    border-radius: 7px 0 0 7px;
    background: linear-gradient(90deg, #2563eb, #60a5fa);
    transition: width 0.7s cubic-bezier(0.16, 1, 0.3, 1);
    margin-left: auto;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.15);
  }

  .bar-fill-away {
    height: 100%;
    border-radius: 0 7px 7px 0;
    background: linear-gradient(90deg, #7c3aed, #a78bfa);
    transition: width 0.7s cubic-bezier(0.16, 1, 0.3, 1);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.15);
  }

  /* Empty state */
  .stats-empty {
    text-align: center;
    padding: 40px 20px;
    color: rgba(255, 255, 255, 0.7);
    font-size: 0.85rem;
    line-height: 1.6;
    text-shadow: 0 1px 4px rgba(0, 0, 0, 0.6);
  }

  .stats-empty-icon {
    width: 48px;
    height: 48px;
    margin: 0 auto 16px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.06);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 1.4rem;
    opacity: 0.6;
  }

  .stats-empty-sub {
    font-size: 0.7rem;
    color: rgba(255, 255, 255, 0.4);
    margin-top: 6px;
  }

  /* Loading */
  .stats-loading {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 80px 20px;
    gap: 14px;
  }

  .stats-loading-ring {
    width: 24px;
    height: 24px;
    border: 2px solid rgba(255, 255, 255, 0.1);
    border-top-color: rgba(139, 92, 246, 0.8);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  .stats-loading-text {
    font-size: 0.75rem;
    color: rgba(255, 255, 255, 0.4);
  }

  /* Reduced motion */
  @media (prefers-reduced-motion: reduce) {
    .event-row,
    .bar-group {
      animation: none !important;
    }
    .bar-fill-home,
    .bar-fill-away {
      transition: none !important;
    }
    .stats-loading-ring {
      animation: none !important;
    }
  }
</style>
