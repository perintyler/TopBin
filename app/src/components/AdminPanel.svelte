<script>
  import { onMount } from 'svelte';

  const initialTab = new URLSearchParams(window.location.search).get('tab') || 'users';
  let activeTab = ['users', 'dead', 'actions'].includes(initialTab) ? initialTab : 'users';
  let users = [];
  let loading = true;
  let freshMode = document.cookie.split('; ').some(c => c === 'topbin_fresh=1');

  // Dead highlights tab state
  let deadHighlights = [];
  let deadLoading = false;
  let undeleting = {};

  onMount(async () => {
    await loadUsers();
    if (activeTab === 'dead') loadDead();
  });

  async function loadUsers() {
    loading = true;
    try {
      const res = await fetch('/api/admin/users');
      if (res.status === 401 || res.status === 403) { window.location.href = '/'; return; }
      if (!res.ok) throw new Error('Failed to load users');
      users = await res.json();
    } catch (err) {
      // silently fail — redirect on auth errors is handled above
    } finally {
      loading = false;
    }
  }

  async function loadDead() {
    deadLoading = true;
    try {
      const res = await fetch('/api/admin/dead-highlights');
      if (!res.ok) throw new Error('Failed');
      deadHighlights = await res.json();
    } catch (err) {
      deadHighlights = [];
    } finally {
      deadLoading = false;
    }
  }

  function switchTab(tab) {
    activeTab = tab;
    if (tab === 'dead' && deadHighlights.length === 0 && !deadLoading) loadDead();
  }

  async function undelete(h) {
    undeleting[h.id] = true;
    undeleting = undeleting;
    try {
      await fetch('/api/admin/unmark-dead/' + encodeURIComponent(h.id), { method: 'POST' });
      deadHighlights = deadHighlights.filter(d => d.id !== h.id);
    } finally {
      delete undeleting[h.id];
      undeleting = undeleting;
    }
  }

  function toggleFreshMode() {
    freshMode = !freshMode;
    if (freshMode) {
      document.cookie = 'topbin_fresh=1; path=/; max-age=86400';
    } else {
      document.cookie = 'topbin_fresh=; path=/; max-age=0';
    }
  }

  function formatDate(dateStr) {
    if (!dateStr) return '—';
    return new Date(dateStr + 'Z').toLocaleDateString();
  }

  function timeAgo(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr + 'Z');
    const now = new Date();
    const diffMs = now - d;
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 30) return `${diffDays}d ago`;
    return formatDate(dateStr);
  }
</script>

<div class="admin-panel">
  <div class="admin-header">
    <a href="/" class="back-link">
      <svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>
      Back
    </a>
    <h1>Admin</h1>
  </div>

  <div class="tabs">
    <button class="tab" class:active={activeTab === 'users'} on:click={() => switchTab('users')}>Users</button>
    <button class="tab" class:active={activeTab === 'dead'} on:click={() => switchTab('dead')}>Dead</button>
    <button class="tab" class:active={activeTab === 'actions'} on:click={() => switchTab('actions')}>Actions</button>
  </div>

  {#if activeTab === 'users'}
    <div class="tab-content">
      {#if loading}
        <div class="loading">Loading users...</div>
      {:else if users.length === 0}
        <div class="empty">No users found</div>
      {:else}
        <div class="users-list">
          {#each users as user}
            <div class="user-card">
              <div class="user-info">
                <div class="user-name-row">
                  <span class="user-email">{user.email}</span>
                  {#if user.developer}<span class="badge dev">dev</span>{/if}
                  {#if user.ghost}<span class="badge ghost">ghost</span>{/if}
                </div>
                <div class="user-meta">
                  Joined {formatDate(user.createdAt)}
                  &middot; Last login {timeAgo(user.lastLoginAt)}
                  {#if user.lastActive}
                    &middot; Active {timeAgo(user.lastActive)}
                  {/if}
                </div>
              </div>
              <div class="user-stats">
                <div class="stat">
                  <span class="stat-value">{user.watched}</span>
                  <span class="stat-label">Watched</span>
                </div>
                <div class="stat">
                  <span class="stat-value">{user.totalViews}</span>
                  <span class="stat-label">Views</span>
                </div>
                <div class="stat">
                  <span class="stat-value">{user.liked}</span>
                  <span class="stat-label">Liked</span>
                </div>
                <div class="stat">
                  <span class="stat-value">{user.disliked}</span>
                  <span class="stat-label">Disliked</span>
                </div>
              </div>
              {#if user.leagues}
                <div class="user-leagues">{user.leagues}</div>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}

  {#if activeTab === 'dead'}
    <div class="tab-content">
      {#if deadLoading}
        <div class="loading">Loading...</div>
      {:else if deadHighlights.length === 0}
        <div class="empty">No manually marked-dead highlights</div>
      {:else}
        <div class="dead-list">
          {#each deadHighlights as h}
            <div class="dead-card">
              <div class="dead-info">
                <div class="dead-title">{h.homeTeam && h.awayTeam ? `${h.homeTeam} vs ${h.awayTeam}` : (h.title || '—')}</div>
                <div class="dead-meta">
                  {h.source || ''}
                  {#if h.publishedAt}&middot; {formatDate(h.publishedAt)}{/if}
                  {#if h.matchSlug}&middot; <a class="dead-link" href="/highlights/{h.matchSlug}" target="_blank">{h.matchSlug}</a>{/if}
                </div>
              </div>
              <button
                class="undelete-btn"
                disabled={!!undeleting[h.id]}
                on:click={() => undelete(h)}
              >{undeleting[h.id] ? '…' : 'Restore'}</button>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}

  {#if activeTab === 'actions'}
    <div class="tab-content">
      <div class="actions-list">
        <div class="action-card">
          <div class="action-row">
            <div class="action-info">
              <div class="action-title">Fresh Eyes</div>
              <div class="action-desc">Preview the feed as a new user. Nothing is watched, liked, or disliked. Your real history is preserved — this just temporarily hides it.</div>
            </div>
            <button class="toggle" class:on={freshMode} on:click={toggleFreshMode}>
              <span class="toggle-knob"></span>
            </button>
          </div>
          {#if freshMode}
            <div class="action-hint">Active — go back to see the fresh feed. Toggle off to restore your normal feed.</div>
          {/if}
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .admin-panel {
    position: fixed;
    inset: 0;
    background: var(--bg-primary);
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    padding: 0 16px calc(16px + var(--safe-bottom));
    z-index: 100;
  }

  .admin-header {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: calc(16px + var(--safe-top)) 0 12px;
    position: sticky;
    top: 0;
    background: var(--bg-primary);
    z-index: 1;
  }

  .back-link {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--accent);
    text-decoration: none;
    font-size: 0.875rem;
    font-weight: 500;
    padding: 6px 10px;
    border-radius: var(--radius-md);
    transition: background 0.15s var(--ease-out);
  }
  .back-link:hover {
    background: var(--accent-dim);
  }

  h1 {
    font-size: 1.25rem;
    font-weight: 700;
    letter-spacing: -0.02em;
  }

  .tabs {
    display: flex;
    gap: 2px;
    background: var(--glass);
    border-radius: var(--radius-lg);
    padding: 3px;
    margin-bottom: 20px;
  }

  .tab {
    flex: 1;
    padding: 8px 16px;
    border: none;
    background: transparent;
    color: var(--text-tertiary);
    font-size: 0.875rem;
    font-weight: 500;
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: all 0.2s var(--ease-out);
    font-family: inherit;
  }
  .tab:hover {
    color: var(--text-secondary);
  }
  .tab.active {
    background: var(--glass-strong);
    color: var(--text-primary);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
  }

  .tab-content {
    animation: fadeIn 0.2s var(--ease-out);
  }

  .loading, .empty {
    text-align: center;
    color: var(--text-tertiary);
    padding: 48px 0;
    font-size: 0.875rem;
  }

  .users-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .user-card {
    background: var(--glass);
    border: 0.5px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .user-name-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .user-email {
    font-weight: 600;
    font-size: 0.9375rem;
    letter-spacing: -0.01em;
  }

  .badge {
    font-size: 0.625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 2px 6px;
    border-radius: 4px;
  }
  .badge.dev {
    background: rgba(99, 102, 241, 0.15);
    color: #818cf8;
  }
  .badge.ghost {
    background: rgba(156, 163, 175, 0.15);
    color: #9ca3af;
  }

  .user-meta {
    font-size: 0.75rem;
    color: var(--text-tertiary);
    margin-top: 3px;
  }

  .user-stats {
    display: flex;
    gap: 20px;
  }

  .stat {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .stat-value {
    font-size: 1.25rem;
    font-weight: 700;
    letter-spacing: -0.02em;
  }

  .stat-label {
    font-size: 0.6875rem;
    color: var(--text-tertiary);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .user-leagues {
    font-size: 0.75rem;
    color: var(--text-tertiary);
    font-family: monospace;
  }

  .actions-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .action-card {
    background: var(--glass);
    border: 0.5px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .action-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  .action-title {
    font-weight: 600;
    font-size: 0.9375rem;
    letter-spacing: -0.01em;
  }

  .action-desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
    margin-top: 3px;
  }

  .action-hint {
    font-size: 0.75rem;
    color: var(--accent);
    padding: 8px 10px;
    background: var(--accent-dim);
    border-radius: var(--radius-md);
  }

  .toggle {
    flex-shrink: 0;
    width: 48px;
    height: 28px;
    border-radius: 14px;
    border: none;
    background: var(--glass-strong);
    padding: 2px;
    cursor: pointer;
    transition: background 0.2s var(--ease-out);
    position: relative;
  }
  .toggle.on {
    background: var(--accent);
  }
  .toggle-knob {
    display: block;
    width: 24px;
    height: 24px;
    border-radius: 12px;
    background: white;
    transition: transform 0.2s var(--ease-out);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
  }
  .toggle.on .toggle-knob {
    transform: translateX(20px);
  }

  .dead-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .dead-card {
    background: var(--glass);
    border: 0.5px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 12px 16px;
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .dead-info {
    flex: 1;
    min-width: 0;
  }

  .dead-title {
    font-weight: 600;
    font-size: 0.875rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dead-meta {
    font-size: 0.75rem;
    color: var(--text-tertiary);
    margin-top: 2px;
  }

  .dead-link {
    color: var(--accent);
    text-decoration: none;
  }
  .dead-link:hover {
    text-decoration: underline;
  }

  .undelete-btn {
    flex-shrink: 0;
    padding: 6px 14px;
    border-radius: var(--radius-md);
    border: 0.5px solid rgba(74, 222, 128, 0.3);
    background: rgba(74, 222, 128, 0.08);
    color: #4ade80;
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: inherit;
    transition: background 0.15s;
  }
  .undelete-btn:hover:not(:disabled) {
    background: rgba(74, 222, 128, 0.16);
  }
  .undelete-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  @keyframes fadeIn {
    from { opacity: 0; transform: translateY(4px); }
    to { opacity: 1; transform: translateY(0); }
  }
</style>
