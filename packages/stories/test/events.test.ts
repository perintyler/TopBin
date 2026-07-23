import { describe, it, expect } from 'vitest';
import { extractKeyMoments, extractPlayerHighlights } from '../src/events';

describe('extractKeyMoments', () => {
  it('returns null for null matchData', () => {
    expect(extractKeyMoments(null)).toBeNull();
  });

  it('returns null for no events', () => {
    expect(extractKeyMoments({ events: undefined })).toBeNull();
  });

  it('returns null for empty events array', () => {
    expect(extractKeyMoments({ events: '[]' })).toBeNull();
  });

  it('extracts goals', () => {
    const events = JSON.stringify([
      { type: 'Goal', minute: 23, player: { name: 'Salah' }, team: { name: 'Liverpool' } },
      { type: 'Substitution', minute: 60, player: { name: 'Diaz' }, team: { name: 'Liverpool' } },
    ]);
    const result = extractKeyMoments({ events });
    expect(result).toEqual(["23' – Salah scores for Liverpool"]);
  });

  it('extracts red cards', () => {
    const events = JSON.stringify([
      { type: 'Card', detail: 'Red Card', minute: 45, player: { name: 'Ramos' }, team: { name: 'PSG' } },
    ]);
    const result = extractKeyMoments({ events });
    expect(result).toEqual(["45' – Ramos sent off (PSG)"]);
  });

  it('handles alternate event format', () => {
    const events = JSON.stringify([
      { event_type: 'goal', time: { elapsed: 10 }, player: 'Haaland', team: 'Man City' },
    ]);
    const result = extractKeyMoments({ events });
    expect(result).toEqual(["10' – Haaland scores for Man City"]);
  });

  it('returns null on invalid JSON', () => {
    expect(extractKeyMoments({ events: 'not json' })).toBeNull();
  });
});

describe('extractPlayerHighlights', () => {
  it('returns null for null matchData', () => {
    expect(extractPlayerHighlights(null)).toBeNull();
  });

  it('counts multiple goals per player', () => {
    const events = JSON.stringify([
      { type: 'Goal', player: { name: 'Haaland' } },
      { type: 'Goal', player: { name: 'Foden' } },
      { type: 'Goal', player: { name: 'Haaland' } },
    ]);
    const result = extractPlayerHighlights({ events });
    expect(result).toEqual([
      { player: 'Haaland', moment: '2 goals' },
      { player: 'Foden', moment: 'Goal' },
    ]);
  });

  it('returns null when no goals', () => {
    const events = JSON.stringify([
      { type: 'Card', player: { name: 'Ramos' } },
    ]);
    expect(extractPlayerHighlights({ events })).toBeNull();
  });
});
