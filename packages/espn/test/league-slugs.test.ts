import { describe, it, expect } from 'vitest';
import { LEAGUE_SLUGS } from '../src/index';

describe('LEAGUE_SLUGS', () => {
  it('maps all expected competition codes', () => {
    const expectedCodes = [
      'PL', 'PD', 'BL1', 'BL2', 'SA', 'FL1',
      'CL', 'EL', 'UECL', 'MLS', 'DED', 'BSA',
      'CLI', 'PPL', 'ELC', 'EL1', 'TSL', 'CFL',
      'SPL', 'JJL', 'ZAP', 'ASL', 'SAPL', 'LMX',
      'WC', 'EPL', 'BL3', 'CSA',
    ];
    for (const code of expectedCodes) {
      expect(LEAGUE_SLUGS[code], `missing ESPN slug for ${code}`).toBeDefined();
    }
  });

  it('maps core European leagues correctly', () => {
    expect(LEAGUE_SLUGS.PL).toBe('eng.1');
    expect(LEAGUE_SLUGS.PD).toBe('esp.1');
    expect(LEAGUE_SLUGS.BL1).toBe('ger.1');
    expect(LEAGUE_SLUGS.SA).toBe('ita.1');
    expect(LEAGUE_SLUGS.FL1).toBe('fra.1');
  });

  it('maps UEFA competitions correctly', () => {
    expect(LEAGUE_SLUGS.CL).toBe('uefa.champions');
    expect(LEAGUE_SLUGS.EL).toBe('uefa.europa');
    expect(LEAGUE_SLUGS.UECL).toBe('uefa.europa.conf');
  });

  it('maps newly added leagues correctly', () => {
    expect(LEAGUE_SLUGS.WC).toBe('fifa.world');
    expect(LEAGUE_SLUGS.EPL).toBe('pol.1');
    expect(LEAGUE_SLUGS.BL3).toBe('ger.3');
    expect(LEAGUE_SLUGS.CSA).toBe('conmebol.sudamericana');
  });

  it('maps South American leagues', () => {
    expect(LEAGUE_SLUGS.CLI).toBe('conmebol.libertadores');
    expect(LEAGUE_SLUGS.CSA).toBe('conmebol.sudamericana');
    expect(LEAGUE_SLUGS.BSA).toBe('bra.1');
    expect(LEAGUE_SLUGS.ASL).toBe('arg.1');
  });

  it('maps lower-tier European leagues', () => {
    expect(LEAGUE_SLUGS.ELC).toBe('eng.2');
    expect(LEAGUE_SLUGS.EL1).toBe('eng.3');
    expect(LEAGUE_SLUGS.BL2).toBe('ger.2');
    expect(LEAGUE_SLUGS.BL3).toBe('ger.3');
    expect(LEAGUE_SLUGS.DED).toBe('ned.1');
    expect(LEAGUE_SLUGS.PPL).toBe('por.1');
  });

  it('has no empty or whitespace-only slugs', () => {
    for (const [code, slug] of Object.entries(LEAGUE_SLUGS)) {
      expect(slug.trim().length, `empty slug for ${code}`).toBeGreaterThan(0);
    }
  });

  it('all slugs follow ESPN format (domain.level or domain.type)', () => {
    for (const [code, slug] of Object.entries(LEAGUE_SLUGS)) {
      expect(slug, `invalid slug format for ${code}: "${slug}"`).toMatch(/^[a-z]+\.[a-z0-9.]+$/);
    }
  });
});
