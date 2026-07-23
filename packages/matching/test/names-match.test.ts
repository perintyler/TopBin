import { describe, it, expect } from 'vitest';
import { namesMatch, normalizeTeamName } from '../src/index';

describe('namesMatch', () => {
  describe('exact and alias matches', () => {
    it('matches identical names', () => {
      expect(namesMatch('Arsenal', 'Arsenal')).toBe(true);
    });

    it('matches via canonical aliases', () => {
      expect(namesMatch('Man Utd', 'Manchester United')).toBe(true);
      expect(namesMatch('Wolves', 'Wolverhampton Wanderers')).toBe(true);
      expect(namesMatch('PSG', 'Paris Saint-Germain')).toBe(true);
      expect(namesMatch('Bayern Munich', 'Bayern')).toBe(true);
      expect(namesMatch('Borussia Dortmund', 'Dortmund')).toBe(true);
      expect(namesMatch('Inter Milan', 'Internazionale')).toBe(true);
    });

    it('matches with FC/SC suffix stripping', () => {
      expect(namesMatch('Arsenal FC', 'Arsenal')).toBe(true);
      expect(namesMatch('AFC Bournemouth', 'Bournemouth')).toBe(true);
    });
  });

  describe('false positive prevention', () => {
    it('rejects teams sharing only "City"', () => {
      expect(namesMatch('Bristol City', 'Manchester City')).toBe(false);
      expect(namesMatch('Leicester City', 'Manchester City')).toBe(false);
      expect(namesMatch('Norwich City', 'Stoke City')).toBe(false);
    });

    it('rejects teams sharing only "Real"', () => {
      expect(namesMatch('Real Madrid', 'Real Sociedad')).toBe(false);
      expect(namesMatch('Real Madrid', 'Real Betis')).toBe(false);
    });

    it('rejects teams sharing only "United"', () => {
      expect(namesMatch('Newcastle United', 'Sheffield United')).toBe(false);
      expect(namesMatch('Leeds United', 'West Ham United')).toBe(false);
    });

    it('rejects teams sharing only "Atletico"', () => {
      expect(namesMatch('Atletico Nacional', 'Atletico Madrid')).toBe(false);
    });

    it('rejects completely different teams', () => {
      expect(namesMatch('Arsenal', 'Chelsea')).toBe(false);
      expect(namesMatch('Liverpool', 'Barcelona')).toBe(false);
    });
  });

  describe('new canonical names — Scotland', () => {
    it('matches Scottish teams', () => {
      expect(namesMatch('Hibs', 'Hibernian')).toBe(true);
      expect(namesMatch('Killie', 'Kilmarnock')).toBe(true);
      expect(namesMatch('Hearts of Midlothian', 'Hearts')).toBe(true);
      expect(namesMatch('Saint Mirren', 'St Mirren')).toBe(true);
    });
  });

  describe('new canonical names — Eredivisie', () => {
    it('matches Dutch teams', () => {
      expect(namesMatch('AZ', 'AZ Alkmaar')).toBe(true);
      expect(namesMatch('FC Twente', 'Twente')).toBe(true);
      expect(namesMatch('SC Heerenveen', 'Heerenveen')).toBe(true);
      expect(namesMatch('FC Groningen', 'Groningen')).toBe(true);
    });
  });

  describe('new canonical names — 2./3. Bundesliga', () => {
    it('matches German lower-tier teams', () => {
      expect(namesMatch('Schalke 04', 'FC Schalke 04')).toBe(true);
      expect(namesMatch('Hannover 96', 'Hannover')).toBe(true);
      expect(namesMatch('Nuremberg', '1. FC Nürnberg')).toBe(true);
      expect(namesMatch('SC Paderborn', 'Paderborn')).toBe(true);
    });
  });

  describe('new canonical names — South America', () => {
    it('matches Argentine teams', () => {
      expect(namesMatch('Vélez Sarsfield', 'Velez')).toBe(true);
      expect(namesMatch('Newell\'s Old Boys', 'Newells')).toBe(true);
      expect(namesMatch('Estudiantes de La Plata', 'Estudiantes')).toBe(true);
      expect(namesMatch('Talleres Córdoba', 'Talleres')).toBe(true);
    });

    it('matches Chilean teams', () => {
      expect(namesMatch('Universidad Católica', 'U Catolica')).toBe(true);
      expect(namesMatch('Universidad de Chile', 'U de Chile')).toBe(true);
    });

    it('matches Colombian teams', () => {
      expect(namesMatch('Atl Nacional', 'Atletico Nacional')).toBe(true);
      expect(namesMatch('Junior Barranquilla', 'Junior')).toBe(true);
    });
  });

  describe('new canonical names — K-League', () => {
    it('matches Korean teams', () => {
      expect(namesMatch('Ulsan Hyundai', 'Ulsan')).toBe(true);
      expect(namesMatch('Jeonbuk Hyundai Motors', 'Jeonbuk')).toBe(true);
      expect(namesMatch('Pohang Steelers', 'Pohang')).toBe(true);
    });
  });
});

describe('normalizeTeamName', () => {
  it('handles accented characters', () => {
    expect(normalizeTeamName('Nürnberg')).toBe('nurnberg');
    expect(normalizeTeamName('Bodø/Glimt')).toBe('bodo glimt');
    expect(normalizeTeamName('Córdoba')).toBe('cordoba');
  });

  it('strips common tokens', () => {
    expect(normalizeTeamName('Arsenal FC')).toBe('arsenal');
    expect(normalizeTeamName('RB Leipzig')).toBe('leipzig');
    expect(normalizeTeamName('SC Freiburg')).toBe('freiburg');
  });
});
