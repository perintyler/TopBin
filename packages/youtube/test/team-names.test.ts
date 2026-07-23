import { describe, it, expect } from 'vitest';
import { normalizeTeamName, namesMatch, titleContainsTeam } from '../src/team-names.js';

describe('normalizeTeamName', () => {
  it('normalizes common aliases', () => {
    expect(normalizeTeamName('Man United')).toBe('manchester united');
    expect(normalizeTeamName('Wolves')).toBe('wolverhampton');
    expect(normalizeTeamName('PSG')).toBe('paris saint germain');
    expect(normalizeTeamName('Bayern Munich')).toBe('bayern');
    expect(normalizeTeamName('Borussia Dortmund')).toBe('dortmund');
  });

  it('strips common suffixes', () => {
    expect(normalizeTeamName('Arsenal FC')).toBe('arsenal');
    expect(normalizeTeamName('AFC Bournemouth')).toBe('bournemouth');
  });
});

describe('namesMatch', () => {
  it('matches exact names', () => {
    expect(namesMatch('Arsenal', 'Arsenal')).toBe(true);
  });

  it('matches aliases', () => {
    expect(namesMatch('Man Utd', 'Manchester United')).toBe(true);
    expect(namesMatch('Wolves', 'Wolverhampton Wanderers')).toBe(true);
  });

  it('rejects different teams', () => {
    expect(namesMatch('Arsenal', 'Chelsea')).toBe(false);
  });
});

describe('titleContainsTeam', () => {
  it('finds team in video title', () => {
    expect(titleContainsTeam('Arsenal vs Chelsea | HIGHLIGHTS', 'Arsenal')).toBe(true);
    expect(titleContainsTeam('Arsenal vs Chelsea | HIGHLIGHTS', 'Chelsea')).toBe(true);
  });

  it('finds aliased team names', () => {
    expect(titleContainsTeam('Wolves 2-1 Man City | Highlights', 'Wolverhampton Wanderers')).toBe(true);
    expect(titleContainsTeam('Wolves 2-1 Man City | Highlights', 'Manchester City')).toBe(true);
  });

  it('rejects teams not in title', () => {
    expect(titleContainsTeam('Arsenal vs Chelsea | HIGHLIGHTS', 'Liverpool')).toBe(false);
  });
});
