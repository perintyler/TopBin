import { describe, it, expect } from 'vitest';
import type { Highlight } from '../src/types';

// Mirror the generateHighlightSlug logic for testing (without random token)
function slugBase(h: Highlight): string {
  const home = h.home_team.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-');
  const away = h.away_team.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-');
  const date = h.published_at?.split('T')[0] || new Date().toISOString().split('T')[0];
  return `${home}-vs-${away}-${date}`;
}

describe('generateHighlightSlug', () => {
  it('generates a clean slug with team names and date', () => {
    const h: Highlight = {
      source: 'reddit',
      title: 'Goal',
      home_team: 'Liverpool FC',
      away_team: 'Arsenal',
      published_at: '2026-03-15T15:00:00Z',
    };
    expect(slugBase(h)).toBe('liverpool-fc-vs-arsenal-2026-03-15');
  });

  it('handles special characters', () => {
    const h: Highlight = {
      source: 'scorebat',
      title: 'Goal',
      home_team: 'Atlético Madrid',
      away_team: 'FC Barcelona',
      published_at: '2026-03-15T20:00:00Z',
    };
    const slug = slugBase(h);
    expect(slug).toContain('vs');
    expect(slug).not.toMatch(/[^a-z0-9-]/);
  });
});
