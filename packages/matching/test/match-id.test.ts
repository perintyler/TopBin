import { describe, it, expect } from 'vitest';
import {
  normalizeTeamName,
  namesMatch,
  canonicalMatchId,
  matchIdFromMatch,
  matchIdFromHighlight,
  resolveCompetitionCode,
  inferLeagueFromTeams,
} from '../src/index';

// ─────────────────────────────────────────────────────────────────────────────
// normalizeTeamName — canonical resolution
// ─────────────────────────────────────────────────────────────────────────────

describe('normalizeTeamName', () => {
  describe('accent & diacritic handling', () => {
    it('strips NFD diacritics', () => {
      expect(normalizeTeamName('Nürnberg')).toBe('nurnberg');
      expect(normalizeTeamName('Córdoba')).toBe('cordoba');
      expect(normalizeTeamName('Vélez Sarsfield')).toBe('velez sarsfield');
      expect(normalizeTeamName('Lanús')).toBe('lanus');
      expect(normalizeTeamName('Atlético Madrid')).toBe('atletico madrid');
      expect(normalizeTeamName('Querétaro')).toBe('queretaro');
      expect(normalizeTeamName('Mazatlán FC')).toBe('mazatlan');
    });

    it('transliterates ø, ð, ł, ß', () => {
      expect(normalizeTeamName('Bodø/Glimt')).toBe('bodo glimt');
      expect(normalizeTeamName('Malmö FF')).toBe('malmo');
    });

    it('handles fancy quotes and apostrophes', () => {
      expect(normalizeTeamName("Newell's Old Boys")).toBe('newells');
      expect(normalizeTeamName("Newell\u2019s Old Boys")).toBe('newells'); // right single quote
      expect(normalizeTeamName("Nott'ham Forest")).toBe('nottingham');
    });
  });

  describe('token stripping (FC, SC, AFC, etc.)', () => {
    it('strips common prefixes/suffixes', () => {
      expect(normalizeTeamName('Arsenal FC')).toBe('arsenal');
      expect(normalizeTeamName('AFC Bournemouth')).toBe('bournemouth');
      expect(normalizeTeamName('SC Freiburg')).toBe('freiburg');
      expect(normalizeTeamName('RB Leipzig')).toBe('leipzig');
      expect(normalizeTeamName('AC Milan')).toBe('milan');
      expect(normalizeTeamName('AS Monaco')).toBe('monaco');
      expect(normalizeTeamName('SSC Napoli')).toBe('napoli');
      expect(normalizeTeamName('SL Benfica')).toBe('benfica');
    });

    it('does not strip tokens that are part of the name', () => {
      // "FC" inside "Sanfrecce" should not be stripped
      expect(normalizeTeamName('Sanfrecce Hiroshima')).toBe('sanfrecce hiroshima');
    });
  });

  describe('canonical alias resolution', () => {
    // These are the real displayName → shortName pairs from our ESPN data
    it('resolves ESPN displayName to canonical', () => {
      expect(normalizeTeamName('Manchester United')).toBe('manchester united');
      expect(normalizeTeamName('Manchester City')).toBe('manchester city');
      expect(normalizeTeamName('Tottenham Hotspur')).toBe('tottenham');
      expect(normalizeTeamName('Wolverhampton Wanderers')).toBe('wolverhampton');
      expect(normalizeTeamName('Brighton & Hove Albion')).toBe('brighton');
      expect(normalizeTeamName('West Ham United')).toBe('west ham');
      expect(normalizeTeamName('Newcastle United')).toBe('newcastle');
      expect(normalizeTeamName('Nottingham Forest')).toBe('nottingham');
      expect(normalizeTeamName('Leicester City')).toBe('leicester');
    });

    it('resolves ESPN shortName to same canonical', () => {
      expect(normalizeTeamName('Man United')).toBe('manchester united');
      expect(normalizeTeamName('Man City')).toBe('manchester city');
      expect(normalizeTeamName('Spurs')).toBe('tottenham');
      expect(normalizeTeamName('Wolves')).toBe('wolverhampton');
      expect(normalizeTeamName('Nottm Forest')).toBe('nottingham');
      expect(normalizeTeamName('C Palace')).toBe('crystal palace');
    });

    it('resolves German teams across sources', () => {
      // football-data uses short, ESPN uses full
      expect(normalizeTeamName('Bayern Munich')).toBe('bayern');
      expect(normalizeTeamName('Bayern')).toBe('bayern');
      expect(normalizeTeamName('Bayern Munchen')).toBe('bayern'); // SofaScore variant
      expect(normalizeTeamName('Borussia Dortmund')).toBe('dortmund');
      expect(normalizeTeamName('Dortmund')).toBe('dortmund');
      expect(normalizeTeamName('BVB')).toBe('dortmund');
      expect(normalizeTeamName('Bayer Leverkusen')).toBe('leverkusen');
      expect(normalizeTeamName('Bayer 04 Leverkusen')).toBe('leverkusen');
      expect(normalizeTeamName('Eintracht Frankfurt')).toBe('frankfurt');
      expect(normalizeTeamName('VfB Stuttgart')).toBe('stuttgart');
      expect(normalizeTeamName('RB Leipzig')).toBe('leipzig');
      expect(normalizeTeamName('Rasenballsport Leipzig')).toBe('leipzig');
      expect(normalizeTeamName('TSG Hoffenheim')).toBe('hoffenheim');
      expect(normalizeTeamName('Borussia Mönchengladbach')).toBe('monchengladbach');
      expect(normalizeTeamName("M'gladbach")).toBe('monchengladbach');
    });

    it('resolves Italian teams across sources', () => {
      expect(normalizeTeamName('Internazionale')).toBe('inter');
      expect(normalizeTeamName('Inter Milan')).toBe('inter');
      expect(normalizeTeamName('AC Milan')).toBe('milan');
      expect(normalizeTeamName('Juventus')).toBe('juventus');
      expect(normalizeTeamName('Juve')).toBe('juventus');
    });

    it('resolves Spanish teams across sources', () => {
      expect(normalizeTeamName('Atlético Madrid')).toBe('atletico madrid');
      expect(normalizeTeamName('Atletico de Madrid')).toBe('atletico madrid');
      expect(normalizeTeamName('Club Atletico de Madrid')).toBe('atletico madrid');
      expect(normalizeTeamName('Atleti')).toBe('atletico madrid'); // football-data
      expect(normalizeTeamName('Athletic Club')).toBe('athletic bilbao');
      expect(normalizeTeamName('Athletic Bilbao')).toBe('athletic bilbao');
    });

    it('resolves French teams across sources', () => {
      expect(normalizeTeamName('Paris Saint-Germain')).toBe('paris saint germain');
      expect(normalizeTeamName('PSG')).toBe('paris saint germain');
      expect(normalizeTeamName('Paris SG')).toBe('paris saint germain');
      expect(normalizeTeamName('Olympique Marseille')).toBe('marseille');
      expect(normalizeTeamName('Olympique Lyonnais')).toBe('lyon');
    });

    it('resolves 2. Bundesliga teams', () => {
      expect(normalizeTeamName('FC Schalke 04')).toBe('schalke');
      expect(normalizeTeamName('Schalke 04')).toBe('schalke');
      expect(normalizeTeamName('S04')).toBe('schalke');
      expect(normalizeTeamName('Hannover 96')).toBe('hannover');
      expect(normalizeTeamName('H96')).toBe('hannover');
      expect(normalizeTeamName('SC Paderborn 07')).toBe('paderborn');
      expect(normalizeTeamName('1. FC Nürnberg')).toBe('nurnberg');
      expect(normalizeTeamName('Nuremberg')).toBe('nurnberg');
      expect(normalizeTeamName('SpVgg Greuther Fürth')).toBe('greuther furth');
      expect(normalizeTeamName('Fortuna Düsseldorf')).toBe('f dusseldorf');
      expect(normalizeTeamName('SV Darmstadt 98')).toBe('darmstadt');
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// namesMatch — cross-source team matching
// ─────────────────────────────────────────────────────────────────────────────

describe('namesMatch', () => {
  describe('identical after normalization', () => {
    it('matches same name', () => {
      expect(namesMatch('Arsenal', 'Arsenal')).toBe(true);
      expect(namesMatch('arsenal', 'ARSENAL')).toBe(true);
    });
  });

  describe('ESPN displayName ↔ shortName', () => {
    // Real pairs from team-logos.json
    const espnPairs: [string, string][] = [
      ['Manchester United', 'Man United'],
      ['Manchester City', 'Man City'],
      ['Tottenham Hotspur', 'Spurs'],
      ['Wolverhampton Wanderers', 'Wolves'],
      ['Brighton & Hove Albion', 'Brighton'],
      ['AFC Bournemouth', 'Bournemouth'],
      ['Newcastle United', 'Newcastle'],
      ['West Ham United', 'West Ham'],
      ['Nottingham Forest', 'Nottm Forest'],
      ['Leicester City', 'Leicester'],
      ['Crystal Palace', 'C Palace'],
      ['Ipswich Town', 'Ipswich'],
      ['Leeds United', 'Leeds'],
      ['Queens Park Rangers', 'QPR'],
      ['Preston North End', 'Preston'],
    ];

    for (const [display, short] of espnPairs) {
      it(`${display} ↔ ${short}`, () => {
        expect(namesMatch(display, short)).toBe(true);
      });
    }
  });

  describe('ESPN displayName ↔ football-data.org name', () => {
    // football-data uses different conventions than ESPN
    const crossSourcePairs: [string, string][] = [
      ['Bayern Munich', 'FC Bayern München'],
      ['Borussia Dortmund', 'BVB'],
      ['Bayer Leverkusen', 'Bayer 04 Leverkusen'],
      ['Eintracht Frankfurt', 'Frankfurt'],
      ['VfB Stuttgart', 'Stuttgart'],
      ['Internazionale', 'Inter Milan'],
      ['Paris Saint-Germain', 'PSG'],
      ['Atlético Madrid', 'Atleti'],
      ['Athletic Club', 'Athletic Bilbao'],
      ['Olympique Marseille', 'Marseille'],
      ['Sporting CP', 'Sporting Lisbon'],
      ['SL Benfica', 'Benfica'],
    ];

    for (const [espn, fd] of crossSourcePairs) {
      it(`${espn} ↔ ${fd}`, () => {
        expect(namesMatch(espn, fd)).toBe(true);
      });
    }
  });

  describe('SofaScore name ↔ football-data name', () => {
    // SofaScore uses its own naming conventions
    const sofaPairs: [string, string][] = [
      ['Wolverhampton', 'Wolves'],
      ['Nottingham Forest', 'Forest'],
      ['Borussia Mönchengladbach', "M'gladbach"],
      ['Red Star Belgrade', 'Crvena Zvezda'],
      ['Sparta Prague', 'Sparta Praha'],
      ['Olympiacos Piraeus', 'Olympiakos'],
    ];

    for (const [sofa, fd] of sofaPairs) {
      it(`${sofa} ↔ ${fd}`, () => {
        expect(namesMatch(sofa, fd)).toBe(true);
      });
    }
  });

  describe('Reddit title variants ↔ canonical', () => {
    // Reddit titles often have abbreviated or informal names
    const redditPairs: [string, string][] = [
      ['Man Utd', 'Manchester United'],
      ['Wolves', 'Wolverhampton Wanderers'],
      ['Barca', 'Barcelona'],
      ['Juve', 'Juventus'],
      ['PSG', 'Paris Saint-Germain'],
      ['Bayern', 'Bayern Munich'],
      ['Dortmund', 'Borussia Dortmund'],
      ['Inter', 'Internazionale'],
      ['Atletico', 'Atlético Madrid'],
    ];

    for (const [reddit, canonical] of redditPairs) {
      it(`${reddit} ↔ ${canonical}`, () => {
        expect(namesMatch(reddit, canonical)).toBe(true);
      });
    }
  });

  describe('false positives — MUST NOT match', () => {
    // These share words but are completely different teams
    const falsePositives: [string, string][] = [
      // "City" collisions
      ['Manchester City', 'Bristol City'],
      ['Manchester City', 'Leicester City'],
      ['Manchester City', 'Norwich City'],
      ['Manchester City', 'Stoke City'],
      ['Manchester City', 'Hull City'],
      ['Manchester City', 'Swansea City'],
      ['Manchester City', 'Cardiff City'],
      ['Manchester City', 'Coventry City'],
      ['Leicester City', 'Bristol City'],
      ['Norwich City', 'Stoke City'],

      // "United" collisions
      ['Manchester United', 'Newcastle United'],
      ['Manchester United', 'Sheffield United'],
      ['Manchester United', 'Leeds United'],
      ['Manchester United', 'West Ham United'],
      ['Newcastle United', 'Sheffield United'],
      ['Leeds United', 'West Ham United'],

      // "Real" collisions
      ['Real Madrid', 'Real Sociedad'],
      ['Real Madrid', 'Real Betis'],
      ['Real Betis', 'Real Sociedad'],

      // "Atletico" collisions
      ['Atletico Madrid', 'Atletico Nacional'],
      ['Atletico Madrid', 'Atletico Tucuman'],

      // "Sporting" collisions
      ['Sporting CP', 'Sporting Cristal'],
      ['Sporting CP', 'Sporting Kansas City'],

      // "Nacional" collisions
      ['Nacional Montevideo', 'Atletico Nacional'],
      ['Nacional Potosi', 'Nacional Montevideo'],

      // "Orlando" collisions (MLS vs South Africa)
      ['Orlando City', 'Orlando Pirates'],

      // "Inter" collisions
      ['Inter Milan', 'Inter Miami'],

      // "Independiente" collisions
      ['Independiente', 'Independiente del Valle'],
      ['Independiente', 'Independiente Rivadavia'],

      // "Dundee" collisions
      ['Dundee', 'Dundee United'],

      // NOTE: Barcelona ↔ Barcelona SC both normalize to "barcelona" (SC is stripped).
      // They are disambiguated by competition code in the match ID, not by namesMatch.

      // Completely different teams
      ['Arsenal', 'Chelsea'],
      ['Liverpool', 'Barcelona'],
      ['Bayern Munich', 'Borussia Dortmund'],

      // "Sparta" collisions
      ['Sparta Praha', 'Sparta Rotterdam'],
    ];

    for (const [a, b] of falsePositives) {
      it(`${a} ✗ ${b}`, () => {
        expect(namesMatch(a, b)).toBe(false);
      });
    }
  });

  describe('tricky edge cases', () => {
    it('handles teams with numbers', () => {
      expect(namesMatch('Schalke 04', 'FC Schalke 04')).toBe(true);
      expect(namesMatch('Hannover 96', 'Hannover')).toBe(true);
      expect(namesMatch('1. FC Nürnberg', 'Nuremberg')).toBe(true);
      expect(namesMatch('1. FC Heidenheim 1846', 'Heidenheim')).toBe(true);
      expect(namesMatch('Darmstadt 98', 'SV Darmstadt 98')).toBe(true);
    });

    it('handles South American teams with city suffixes', () => {
      expect(namesMatch('Vélez Sarsfield', 'Velez')).toBe(true);
      expect(namesMatch("Newell's Old Boys", 'Newells')).toBe(true);
      expect(namesMatch('Estudiantes de La Plata', 'Estudiantes')).toBe(true);
      expect(namesMatch('Talleres (Córdoba)', 'Talleres')).toBe(true);
      expect(namesMatch('Junior Barranquilla', 'Junior')).toBe(true);
      expect(namesMatch('San Lorenzo de Almagro', 'San Lorenzo')).toBe(true);
    });

    it('handles K-League teams', () => {
      expect(namesMatch('Ulsan Hyundai', 'Ulsan')).toBe(true);
      expect(namesMatch('Ulsan HD', 'Ulsan')).toBe(true);
      expect(namesMatch('Jeonbuk Hyundai Motors', 'Jeonbuk')).toBe(true);
      expect(namesMatch('Pohang Steelers', 'Pohang')).toBe(true);
    });

    it('handles Dutch teams', () => {
      expect(namesMatch('AZ Alkmaar', 'AZ')).toBe(true);
      expect(namesMatch('FC Twente', 'Twente')).toBe(true);
      expect(namesMatch('PSV Eindhoven', 'PSV')).toBe(true);
      expect(namesMatch('Ajax Amsterdam', 'Ajax')).toBe(true);
      expect(namesMatch('Feyenoord Rotterdam', 'Feyenoord')).toBe(true);
      expect(namesMatch('SC Heerenveen', 'Heerenveen')).toBe(true);
    });

    it('handles Portuguese teams', () => {
      expect(namesMatch('Sporting CP', 'Sporting')).toBe(true);
      expect(namesMatch('Sporting Lisbon', 'Sporting')).toBe(true);
      expect(namesMatch('Sporting Clube de Portugal', 'Sporting')).toBe(true);
      expect(namesMatch('SL Benfica', 'Benfica')).toBe(true);
      expect(namesMatch('FC Porto', 'Porto')).toBe(true);
    });

    it('handles MLS teams', () => {
      expect(namesMatch('NY Red Bulls', 'New York Red Bulls')).toBe(true);
      expect(namesMatch('NYCFC', 'New York City')).toBe(true);
      expect(namesMatch('LAFC', 'Los Angeles FC')).toBe(true);
      expect(namesMatch('LA Galaxy', 'Los Angeles Galaxy')).toBe(true);
      expect(namesMatch('Charlotte FC', 'Charlotte')).toBe(true);
    });

    it('handles Czech/Polish teams', () => {
      expect(namesMatch('Sparta Prague', 'Sparta Praha')).toBe(true);
      expect(namesMatch('Slavia Prague', 'Slavia Praha')).toBe(true);
      expect(namesMatch('Viktoria Plzeň', 'Viktoria Plzen')).toBe(true);
      expect(namesMatch('Legia Warsaw', 'Legia Warszawa')).toBe(true);
      expect(namesMatch('Raków Czestochowa', 'Rakow')).toBe(true);
    });

    it('handles Scottish teams', () => {
      expect(namesMatch('Hibs', 'Hibernian')).toBe(true);
      expect(namesMatch('Killie', 'Kilmarnock')).toBe(true);
      expect(namesMatch('Hearts of Midlothian', 'Hearts')).toBe(true);
      expect(namesMatch('Saint Mirren', 'St Mirren')).toBe(true);
      expect(namesMatch('Saint Johnstone', 'St Johnstone')).toBe(true);
    });

    it('handles Turkish teams', () => {
      expect(namesMatch('Fatih Karagümrük', 'Karagumruk')).toBe(true);
      expect(namesMatch('Istanbul Basaksehir FK', 'Istanbul BB')).toBe(true);
      expect(namesMatch('Istanbul Basaksehir', 'Basaksehir')).toBe(true);
    });

    it('handles Norwegian teams', () => {
      expect(namesMatch('Bodø/Glimt', 'Bodo Glimt')).toBe(true);
      expect(namesMatch('Bodø/Glimt', 'Bod Glimt')).toBe(true);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// canonicalMatchId — deterministic ID generation
// ─────────────────────────────────────────────────────────────────────────────

describe('canonicalMatchId', () => {
  it('generates correct format', () => {
    const id = canonicalMatchId('Arsenal', 'Chelsea', '2026-03-10', 'PL');
    expect(id).toBe('PL:arsenal:chelsea:2026-03-10');
  });

  it('normalizes team names in the ID', () => {
    const id = canonicalMatchId('Manchester United', 'Wolverhampton Wanderers', '2026-03-10', 'PL');
    expect(id).toBe('PL:manchester united:wolverhampton:2026-03-10');
  });

  it('strips datetime to date-only', () => {
    const id = canonicalMatchId('Arsenal', 'Chelsea', '2026-03-10T20:00:00Z', 'PL');
    expect(id).toBe('PL:arsenal:chelsea:2026-03-10');
  });

  it('produces same ID regardless of source name variation', () => {
    const fromEspn = canonicalMatchId('Borussia Dortmund', 'Bayern Munich', '2026-03-10', 'BL1');
    const fromFD = canonicalMatchId('Dortmund', 'FC Bayern München', '2026-03-10', 'BL1');
    const fromSofa = canonicalMatchId('BVB', 'Bayern Munchen', '2026-03-10', 'BL1');
    const fromReddit = canonicalMatchId('Dortmund', 'Bayern', '2026-03-10', 'BL1');

    expect(fromEspn).toBe(fromFD);
    expect(fromFD).toBe(fromSofa);
    expect(fromSofa).toBe(fromReddit);
    expect(fromReddit).toBe('BL1:dortmund:bayern:2026-03-10');
  });

  it('produces same ID for Italian teams across sources', () => {
    const fromEspn = canonicalMatchId('Internazionale', 'AC Milan', '2026-03-10', 'SA');
    const fromSofa = canonicalMatchId('Inter Milan', 'Milan', '2026-03-10', 'SA');
    const fromReddit = canonicalMatchId('Inter', 'Milan', '2026-03-10', 'SA');

    expect(fromEspn).toBe(fromSofa);
    expect(fromSofa).toBe(fromReddit);
    expect(fromReddit).toBe('SA:inter:milan:2026-03-10');
  });

  it('produces same ID for Spanish teams across sources', () => {
    const fromEspn = canonicalMatchId('Atlético Madrid', 'Athletic Club', '2026-03-10', 'PD');
    const fromFD = canonicalMatchId('Atleti', 'Athletic Bilbao', '2026-03-10', 'PD');

    expect(fromEspn).toBe(fromFD);
    expect(fromFD).toBe('PD:atletico madrid:athletic bilbao:2026-03-10');
  });

  it('produces same ID for French teams across sources', () => {
    const fromEspn = canonicalMatchId('Paris Saint-Germain', 'Olympique Marseille', '2026-03-10', 'FL1');
    const fromReddit = canonicalMatchId('PSG', 'Marseille', '2026-03-10', 'FL1');

    expect(fromEspn).toBe(fromReddit);
    expect(fromReddit).toBe('FL1:paris saint germain:marseille:2026-03-10');
  });

  it('produces same ID for English teams across sources', () => {
    const fromEspn = canonicalMatchId('Wolverhampton Wanderers', 'Nottingham Forest', '2026-03-10', 'PL');
    const fromReddit = canonicalMatchId('Wolves', 'Forest', '2026-03-10', 'PL');
    const fromSofa = canonicalMatchId('Wolverhampton', 'Nottm Forest', '2026-03-10', 'PL');

    expect(fromEspn).toBe(fromReddit);
    expect(fromReddit).toBe(fromSofa);
    expect(fromSofa).toBe('PL:wolverhampton:nottingham:2026-03-10');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// matchIdFromMatch — match record → ID
// ─────────────────────────────────────────────────────────────────────────────

describe('matchIdFromMatch', () => {
  it('generates correct ID from match record', () => {
    const id = matchIdFromMatch({
      homeTeam: 'Arsenal',
      awayTeam: 'Chelsea',
      utcDate: '2026-03-10T20:00:00Z',
      competitionCode: 'PL',
    });
    expect(id).toBe('PL:arsenal:chelsea:2026-03-10');
  });

  it('normalizes team names from football-data format', () => {
    const id = matchIdFromMatch({
      homeTeam: 'Wolverhampton Wanderers',
      awayTeam: 'AFC Bournemouth',
      utcDate: '2026-02-22T15:00:00Z',
      competitionCode: 'PL',
    });
    expect(id).toBe('PL:wolverhampton:bournemouth:2026-02-22');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// matchIdFromHighlight — highlight record → ID (with league inference)
// ─────────────────────────────────────────────────────────────────────────────

describe('matchIdFromHighlight', () => {
  it('uses explicit leagueCode', () => {
    const id = matchIdFromHighlight({
      homeTeam: 'Arsenal',
      awayTeam: 'Chelsea',
      matchDate: '2026-03-10',
      publishedAt: '2026-03-10T22:00:00Z',
      leagueCode: 'PL',
    });
    expect(id).toBe('PL:arsenal:chelsea:2026-03-10');
  });

  it('resolves league from display name', () => {
    const id = matchIdFromHighlight({
      homeTeam: 'Arsenal',
      awayTeam: 'Chelsea',
      matchDate: '2026-03-10',
      publishedAt: '2026-03-10T22:00:00Z',
      league: 'Premier League',
    });
    expect(id).toBe('PL:arsenal:chelsea:2026-03-10');
  });

  it('infers league from team names when league unknown', () => {
    const id = matchIdFromHighlight({
      homeTeam: 'Galatasaray',
      awayTeam: 'Fenerbahce',
      publishedAt: '2026-03-10T22:00:00Z',
    });
    expect(id).toBe('TSL:galatasaray:fenerbahce:2026-03-10');
  });

  it('prefers team-based inference over league string', () => {
    // Team inference should take priority (more reliable than parsed league strings)
    const id = matchIdFromHighlight({
      homeTeam: 'Celtic',
      awayTeam: 'Rangers',
      matchDate: '2026-03-10',
      publishedAt: '2026-03-10T22:00:00Z',
      league: 'Scottish Premiership',
    });
    expect(id).toBe('SPL:celtic:rangers:2026-03-10');
  });

  it('uses matchDate over publishedAt when available', () => {
    const id = matchIdFromHighlight({
      homeTeam: 'Arsenal',
      awayTeam: 'Chelsea',
      matchDate: '2026-03-09',
      publishedAt: '2026-03-10T02:00:00Z', // published next day
      leagueCode: 'PL',
    });
    expect(id).toBe('PL:arsenal:chelsea:2026-03-09');
  });

  it('falls back to publishedAt date when no matchDate', () => {
    const id = matchIdFromHighlight({
      homeTeam: 'Arsenal',
      awayTeam: 'Chelsea',
      publishedAt: '2026-03-10T22:00:00Z',
      leagueCode: 'PL',
    });
    expect(id).toBe('PL:arsenal:chelsea:2026-03-10');
  });

  it('returns null when league cannot be determined', () => {
    const id = matchIdFromHighlight({
      homeTeam: 'Unknown Team A',
      awayTeam: 'Unknown Team B',
      publishedAt: '2026-03-10T22:00:00Z',
    });
    expect(id).toBeNull();
  });

  it('handles messy Reddit-style team names', () => {
    const id = matchIdFromHighlight({
      homeTeam: 'Wolves',
      awayTeam: 'Man Utd',
      matchDate: '2026-03-10',
      publishedAt: '2026-03-10T22:00:00Z',
      league: 'Premier League',
    });
    expect(id).toBe('PL:wolverhampton:manchester united:2026-03-10');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// resolveCompetitionCode — league string → code
// ─────────────────────────────────────────────────────────────────────────────

describe('resolveCompetitionCode', () => {
  it('resolves exact LEAGUE_MAP entries', () => {
    expect(resolveCompetitionCode('Premier League')).toBe('PL');
    expect(resolveCompetitionCode('Bundesliga')).toBe('BL1');
    expect(resolveCompetitionCode('Serie A')).toBe('SA');
    expect(resolveCompetitionCode('Ligue 1')).toBe('FL1');
    expect(resolveCompetitionCode('La Liga')).toBe('PD');
    expect(resolveCompetitionCode('Champions League')).toBe('CL');
    expect(resolveCompetitionCode('Europa League')).toBe('EL');
    expect(resolveCompetitionCode('MLS')).toBe('MLS');
  });

  it('handles case-insensitive matching', () => {
    expect(resolveCompetitionCode('premier league')).toBe('PL');
    expect(resolveCompetitionCode('PREMIER LEAGUE')).toBe('PL');
    expect(resolveCompetitionCode('SERIE A')).toBe('SA');
  });

  it('handles substring variations', () => {
    expect(resolveCompetitionCode('English Premier League')).toBe('PL');
    expect(resolveCompetitionCode('LaLiga')).toBe('PD');
    expect(resolveCompetitionCode('Primera Division')).toBe('PD');
    expect(resolveCompetitionCode('EFL Championship')).toBe('ELC');
    expect(resolveCompetitionCode('UEFA Champions League')).toBe('CL');
    expect(resolveCompetitionCode('UEFA Europa League')).toBe('EL');
    expect(resolveCompetitionCode('UEFA Europa Conference League')).toBe('UECL');
    expect(resolveCompetitionCode('UCL')).toBe('CL');
    expect(resolveCompetitionCode('UEL')).toBe('EL');
    expect(resolveCompetitionCode('UECL')).toBe('UECL');
  });

  it('handles non-European leagues', () => {
    expect(resolveCompetitionCode('Brasileirão')).toBe('BSA');
    expect(resolveCompetitionCode('Campeonato Brasileiro')).toBe('BSA');
    expect(resolveCompetitionCode('Turkish Süper Lig')).toBe('TSL');
    expect(resolveCompetitionCode('Super Lig')).toBe('TSL');
    expect(resolveCompetitionCode('Eredivisie')).toBe('DED');
    expect(resolveCompetitionCode('J1 League')).toBe('JJL');
    expect(resolveCompetitionCode('J-League')).toBe('JJL');
    expect(resolveCompetitionCode('Liga MX')).toBe('LMX');
    expect(resolveCompetitionCode('Copa Libertadores')).toBe('CLI');
    expect(resolveCompetitionCode('Copa Sudamericana')).toBe('CSA');
  });

  it('returns null for unknown leagues', () => {
    expect(resolveCompetitionCode('')).toBeNull();
    expect(resolveCompetitionCode('Some Unknown League')).toBeNull();
  });

  it('conference league does not match europa league', () => {
    expect(resolveCompetitionCode('Europa Conference League')).toBe('UECL');
    expect(resolveCompetitionCode('Conference League')).toBe('UECL');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// inferLeagueFromTeams — team-based league inference
// ─────────────────────────────────────────────────────────────────────────────

describe('inferLeagueFromTeams', () => {
  it('infers Turkish league from Turkish teams', () => {
    expect(inferLeagueFromTeams('Galatasaray', 'Fenerbahce')).toBe('TSL');
    expect(inferLeagueFromTeams('Trabzonspor', 'Besiktas')).toBe('TSL');
  });

  it('infers Scottish league from Scottish teams', () => {
    expect(inferLeagueFromTeams('Celtic', 'Rangers')).toBe('SPL');
    expect(inferLeagueFromTeams('Hibernian', 'Hearts')).toBe('SPL');
  });

  it('infers Argentine league', () => {
    expect(inferLeagueFromTeams('Boca Juniors', 'River Plate')).toBe('ASL');
    expect(inferLeagueFromTeams('Racing Club', 'Independiente')).toBe('ASL');
  });

  it('infers Brazilian league', () => {
    expect(inferLeagueFromTeams('Flamengo', 'Palmeiras')).toBe('BSA');
    expect(inferLeagueFromTeams('Corinthians', 'Sao Paulo')).toBe('BSA');
  });

  it('infers MLS', () => {
    expect(inferLeagueFromTeams('Inter Miami', 'LA Galaxy')).toBe('MLS');
    expect(inferLeagueFromTeams('Seattle Sounders', 'Portland Timbers')).toBe('MLS');
  });

  it('infers J-League', () => {
    expect(inferLeagueFromTeams('Vissel Kobe', 'Kawasaki Frontale')).toBe('JJL');
  });

  it('infers 2. Bundesliga', () => {
    expect(inferLeagueFromTeams('Hertha Berlin', 'Schalke 04')).toBe('BL2');
    expect(inferLeagueFromTeams('Hannover 96', 'Paderborn')).toBe('BL2');
  });

  it('infers Czech league', () => {
    expect(inferLeagueFromTeams('Sparta Prague', 'Slavia Prague')).toBe('CFL');
  });

  it('infers South African league', () => {
    expect(inferLeagueFromTeams('Kaizer Chiefs', 'Orlando Pirates')).toBe('SAPL');
    expect(inferLeagueFromTeams('Mamelodi Sundowns', 'SuperSport United')).toBe('SAPL');
  });

  it('returns null for teams not in the map', () => {
    expect(inferLeagueFromTeams('Unknown FC', 'Mystery United')).toBeNull();
  });

  it('works with only one team recognized', () => {
    // Only home team in map
    expect(inferLeagueFromTeams('Celtic', 'Some Amateur Team')).toBe('SPL');
    // Only away team in map
    expect(inferLeagueFromTeams('Some Amateur Team', 'Rangers')).toBe('SPL');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Cross-source match ID consistency — the critical invariant
// ─────────────────────────────────────────────────────────────────────────────

describe('cross-source ID consistency', () => {
  // The key invariant: the same real-world match must produce the same ID
  // regardless of which data source provided the team names.

  describe('Premier League matches', () => {
    it('Wolves vs Liverpool', () => {
      // football-data.org
      const fd = matchIdFromMatch({ homeTeam: 'Wolverhampton Wanderers', awayTeam: 'Liverpool FC', utcDate: '2026-02-22T15:00:00Z', competitionCode: 'PL' });
      // ESPN
      const espn = canonicalMatchId('Wolverhampton Wanderers', 'Liverpool', '2026-02-22', 'PL');
      // SofaScore
      const sofa = canonicalMatchId('Wolverhampton', 'Liverpool', '2026-02-22', 'PL');
      // Reddit
      const reddit = canonicalMatchId('Wolves', 'Liverpool', '2026-02-22', 'PL');

      expect(fd).toBe(espn);
      expect(espn).toBe(sofa);
      expect(sofa).toBe(reddit);
    });

    it('Brighton vs Man Utd', () => {
      const fd = matchIdFromMatch({ homeTeam: 'Brighton & Hove Albion', awayTeam: 'Manchester United', utcDate: '2026-03-01T17:30:00Z', competitionCode: 'PL' });
      const espn = canonicalMatchId('Brighton & Hove Albion', 'Manchester United', '2026-03-01', 'PL');
      const reddit = canonicalMatchId('Brighton', 'Man Utd', '2026-03-01', 'PL');

      expect(fd).toBe(espn);
      expect(espn).toBe(reddit);
    });

    it('Tottenham vs Crystal Palace', () => {
      const fd = matchIdFromMatch({ homeTeam: 'Tottenham Hotspur', awayTeam: 'Crystal Palace', utcDate: '2026-03-08T15:00:00Z', competitionCode: 'PL' });
      const espn = canonicalMatchId('Tottenham Hotspur', 'Crystal Palace', '2026-03-08', 'PL');
      const reddit = canonicalMatchId('Spurs', 'C Palace', '2026-03-08', 'PL');

      expect(fd).toBe(espn);
      expect(espn).toBe(reddit);
    });
  });

  describe('Bundesliga matches', () => {
    it('Bayern vs Dortmund (Der Klassiker)', () => {
      const fd = matchIdFromMatch({ homeTeam: 'FC Bayern München', awayTeam: 'Borussia Dortmund', utcDate: '2026-03-15T17:30:00Z', competitionCode: 'BL1' });
      const espn = canonicalMatchId('Bayern Munich', 'Borussia Dortmund', '2026-03-15', 'BL1');
      const sofa = canonicalMatchId('Bayern Munchen', 'BVB', '2026-03-15', 'BL1');
      const reddit = canonicalMatchId('Bayern', 'Dortmund', '2026-03-15', 'BL1');

      expect(fd).toBe(espn);
      expect(espn).toBe(sofa);
      expect(sofa).toBe(reddit);
    });

    it('Leverkusen vs Gladbach', () => {
      const fd = matchIdFromMatch({ homeTeam: 'Bayer 04 Leverkusen', awayTeam: 'Borussia Mönchengladbach', utcDate: '2026-03-15T15:30:00Z', competitionCode: 'BL1' });
      const espn = canonicalMatchId('Bayer Leverkusen', "Borussia Mönchengladbach", '2026-03-15', 'BL1');
      const reddit = canonicalMatchId('Leverkusen', "M'gladbach", '2026-03-15', 'BL1');

      expect(fd).toBe(espn);
      expect(espn).toBe(reddit);
    });
  });

  describe('Serie A matches', () => {
    it('Inter vs Milan (Derby della Madonnina)', () => {
      const fd = matchIdFromMatch({ homeTeam: 'FC Internazionale Milano', awayTeam: 'AC Milan', utcDate: '2026-03-22T19:45:00Z', competitionCode: 'SA' });
      const espn = canonicalMatchId('Internazionale', 'AC Milan', '2026-03-22', 'SA');
      const reddit = canonicalMatchId('Inter', 'Milan', '2026-03-22', 'SA');

      expect(fd).toBe(espn);
      expect(espn).toBe(reddit);
    });
  });

  describe('La Liga matches', () => {
    it('Atletico vs Athletic', () => {
      const fd = matchIdFromMatch({ homeTeam: 'Club Atletico de Madrid', awayTeam: 'Athletic Club', utcDate: '2026-03-22T20:00:00Z', competitionCode: 'PD' });
      const espn = canonicalMatchId('Atlético Madrid', 'Athletic Club', '2026-03-22', 'PD');
      const reddit = canonicalMatchId('Atletico', 'Athletic Bilbao', '2026-03-22', 'PD');

      expect(fd).toBe(espn);
      expect(espn).toBe(reddit);
    });
  });

  describe('highlight → match linking', () => {
    it('Reddit highlight links to football-data match', () => {
      const matchId = matchIdFromMatch({
        homeTeam: 'Wolverhampton Wanderers',
        awayTeam: 'AFC Bournemouth',
        utcDate: '2026-02-22T15:00:00Z',
        competitionCode: 'PL',
      });

      const highlightId = matchIdFromHighlight({
        homeTeam: 'Wolves',
        awayTeam: 'Bournemouth',
        matchDate: '2026-02-22',
        publishedAt: '2026-02-22T16:30:00Z',
        league: 'Premier League',
      });

      expect(highlightId).toBe(matchId);
    });

    it('ScoreBat highlight links to football-data match', () => {
      const matchId = matchIdFromMatch({
        homeTeam: 'Borussia Dortmund',
        awayTeam: 'Eintracht Frankfurt',
        utcDate: '2026-03-08T15:30:00Z',
        competitionCode: 'BL1',
      });

      const highlightId = matchIdFromHighlight({
        homeTeam: 'Dortmund',
        awayTeam: 'Frankfurt',
        matchDate: '2026-03-08',
        publishedAt: '2026-03-08T17:00:00Z',
        league: 'Bundesliga',
      });

      expect(highlightId).toBe(matchId);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Production data edge cases — real team name variations from ingested data
//
// These test cases are derived from actual highlight↔match mismatches and
// team name variations observed in the production D1 database.
// ─────────────────────────────────────────────────────────────────────────────

describe('production data: namesMatch', () => {
  describe('ScoreBat → football-data mismatches (real)', () => {
    // These are real pairs from production where ScoreBat and football-data
    // use different names for the same team.
    const pairs: [string, string][] = [
      ['Inter Milan', 'Inter'],
      ['Bodo-Glimt', 'Bodø/Glimt'],
      ['Bayer Leverkusen', 'Leverkusen'],
      ['Atletico Madrid', 'Atleti'],
      ['Newcastle United', 'Newcastle'],
      ['West Bromwich Albion', 'West Brom'],
      ['Charlton Athletic', 'Charlton'],
      ['Swansea City', 'Swansea'],
      ['Tottenham Hotspur', 'Tottenham'],
      ['Nottingham Forest', 'Nottingham'],
      ['AC Milan', 'Milan'],
      ['Manchester City', 'Man City'],
      ['Bayern Munich', 'Bayern'],
      ['Eintracht Frankfurt', 'Frankfurt'],
      ['Borussia Dortmund', 'Dortmund'],
      ['Stoke City', 'Stoke'],
      ['Norwich City', 'Norwich'],
      ['Sheffield Wednesday', 'Sheffield Wed'],
      ['Manchester United', 'Man United'],
      ['RB Bragantino', 'Bragantino'],
      ['Atletico-PR', 'Paranaense'],
      ['Sao Paulo', 'São Paulo'],
    ];

    for (const [scorebat, fd] of pairs) {
      it(`${scorebat} ↔ ${fd}`, () => {
        expect(namesMatch(scorebat, fd)).toBe(true);
      });
    }
  });

  describe('YouTube → football-data mismatches (real)', () => {
    const pairs: [string, string][] = [
      ['Crvena Zvezda', 'Red Star'],
      ['KAIZER CHIEFS', 'Kaizer Chiefs'],
      ['FC Machida Zelvia', 'Machida Zelvia'],
      ['WOLVES', 'Wolves'],
      ['Sheffield United', 'Sheffield Utd'],
      ['Newcastle United', 'Newcastle'],
      ['Ferencváros', 'Ferencvaros'],
      ['Leeds United', 'Leeds'],
      ['AC Pisa', 'Pisa'],
      ['Como 1907', 'Como'],
      ["M'gladbach", 'Borussia Mönchengladbach'],
      ['Barça', 'Barcelona'],
      ['Sanfrecce Hiroshima', 'Sanfreece'],
      ['Viktoria Plzeň', 'Viktoria Plzen'],
      ['Stuttgart', 'VfB Stuttgart'],
    ];

    for (const [yt, fd] of pairs) {
      it(`${yt} ↔ ${fd}`, () => {
        expect(namesMatch(yt, fd)).toBe(true);
      });
    }
  });

  describe('Reddit → football-data mismatches (real)', () => {
    const pairs: [string, string][] = [
      ['Dynamo Dresden', 'D Dresden'],
      ['Porto', 'FC Porto'],
      ['Sporting', 'Sporting CP'],
      ['PSG', 'Paris Saint Germain'],
      ['Bayern Munich', 'Bayern München'],
      ["Borussia M'gladbach", 'Borussia Mönchengladbach'],
      ['Augsburg', 'FC Augsburg'],
      ['Koln', '1. FC Köln'],
    ];

    for (const [reddit, fd] of pairs) {
      it(`${reddit} ↔ ${fd}`, () => {
        expect(namesMatch(reddit, fd)).toBe(true);
      });
    }
  });

  describe('ESPN → football-data mismatches (real)', () => {
    const pairs: [string, string][] = [
      ['Inter Milan', 'Inter'],
      ['Bodo/Glimt', 'Bodø/Glimt'],
      ['Sevilla', 'Sevilla FC'],
      ['Alavés', 'Alaves'],
    ];

    for (const [espn, fd] of pairs) {
      it(`${espn} ↔ ${fd}`, () => {
        expect(namesMatch(espn, fd)).toBe(true);
      });
    }
  });

  describe('Twitter/X → football-data mismatches (real)', () => {
    const pairs: [string, string][] = [
      ['Wolverhampton', 'Wolves'],
      ['Minnesota United', 'Minnesota United FC'],
      ['Cincinnati', 'FC Cincinnati'],
    ];

    for (const [tw, fd] of pairs) {
      it(`${tw} ↔ ${fd}`, () => {
        expect(namesMatch(tw, fd)).toBe(true);
      });
    }
  });
});

describe('production data: normalizeTeamName', () => {
  describe('real team names from production DB', () => {
    // These are actual team names stored in the matches table.
    // Normalization must be stable and deterministic for each.

    it('handles Bundesliga teams from production', () => {
      // All these forms exist in our DB for the same teams
      expect(normalizeTeamName('Bayern München')).toBe(normalizeTeamName('Bayern'));
      expect(normalizeTeamName('Borussia Mönchengladbach')).toBe(normalizeTeamName("M'gladbach"));
      expect(normalizeTeamName('1899 Hoffenheim')).toBe(normalizeTeamName('Hoffenheim'));
      expect(normalizeTeamName('FSV Mainz 05')).toBe(normalizeTeamName('Mainz'));
      expect(normalizeTeamName('VfL Wolfsburg')).toBe(normalizeTeamName('Wolfsburg'));
      expect(normalizeTeamName('Werder Bremen')).toBe(normalizeTeamName('Bremen'));
      expect(normalizeTeamName('FC St. Pauli')).toBe(normalizeTeamName('St. Pauli'));
      expect(normalizeTeamName('VfB Stuttgart')).toBe(normalizeTeamName('Stuttgart'));
      expect(normalizeTeamName('SC Freiburg')).toBe(normalizeTeamName('Freiburg'));
    });

    it('handles 2. Bundesliga teams from production', () => {
      expect(normalizeTeamName('1. FC Magdeburg')).toBe(normalizeTeamName('Magdeburg'));
      expect(normalizeTeamName('1. FC Nürnberg')).toBe(normalizeTeamName('Nürnberg'));
      expect(normalizeTeamName('Fortuna Düsseldorf')).toBe(normalizeTeamName('F Düsseldorf'));
      expect(normalizeTeamName('Dynamo Dresden')).toBe(normalizeTeamName('D Dresden'));
      expect(normalizeTeamName('TSV Eintracht Braunschweig')).toBe(normalizeTeamName('E Braunschweig'));
      expect(normalizeTeamName('SV 07 Elversberg')).toBe(normalizeTeamName('Elversberg'));
      expect(normalizeTeamName('SC Paderborn 07')).toBe(normalizeTeamName('Paderborn'));
      expect(normalizeTeamName('SpVgg Greuther Fürth')).toBe(normalizeTeamName('Greuther Furth'));
      expect(normalizeTeamName('Karlsruher SC')).toBe(normalizeTeamName('Karlsruher'));
      expect(normalizeTeamName('Hertha Berlin')).toBe(normalizeTeamName('Hertha'));
      expect(normalizeTeamName('Hannover 96')).toBe(normalizeTeamName('Hannover'));
      expect(normalizeTeamName('SV Darmstadt 98')).toBe(normalizeTeamName('Darmstadt'));
      expect(normalizeTeamName('Schalke 04')).toBe(normalizeTeamName('Schalke'));
    });

    it('handles Eredivisie teams from production', () => {
      expect(normalizeTeamName('AZ Alkmaar')).toBe(normalizeTeamName('AZ'));
      expect(normalizeTeamName('PSV Eindhoven')).toBe(normalizeTeamName('PSV'));
      expect(normalizeTeamName('Sparta Rotterdam')).toBe(normalizeTeamName('Sparta'));
      expect(normalizeTeamName('NEC Nijmegen')).toBe(normalizeTeamName('NEC'));
      expect(normalizeTeamName('NAC Breda')).toBe(normalizeTeamName('NAC'));
      expect(normalizeTeamName('Fortuna Sittard')).toBe(normalizeTeamName('Sittard'));
      expect(normalizeTeamName('GO Ahead Eagles')).toBe(normalizeTeamName('Go Ahead'));
    });

    it('handles La Liga teams from production', () => {
      expect(normalizeTeamName('Athletic Club')).toBe(normalizeTeamName('Athletic'));
      expect(normalizeTeamName('Atletico Madrid')).toBe(normalizeTeamName('Atleti'));
      expect(normalizeTeamName('Atlético')).toBe(normalizeTeamName('Atletico Madrid'));
      expect(normalizeTeamName('Real Betis')).toBe(normalizeTeamName('Betis'));
      expect(normalizeTeamName('Celta Vigo')).toBe(normalizeTeamName('Celta'));
      expect(normalizeTeamName('Rayo Vallecano')).toBe(normalizeTeamName('Rayo'));
      expect(normalizeTeamName('Barça')).toBe(normalizeTeamName('Barcelona'));
    });

    it('handles Ligue 1 teams from production', () => {
      expect(normalizeTeamName('Paris Saint Germain')).toBe(normalizeTeamName('PSG'));
      expect(normalizeTeamName('Olympique Lyon')).toBe(normalizeTeamName('Lyon'));
      expect(normalizeTeamName('Stade Rennais')).toBe(normalizeTeamName('Rennes'));
    });

    it('handles MLS teams from production', () => {
      expect(normalizeTeamName('Inter Miami CF')).toBe(normalizeTeamName('Inter Miami'));
      expect(normalizeTeamName('Atlanta United FC')).toBe(normalizeTeamName('Atlanta'));
      expect(normalizeTeamName('Houston Dynamo FC')).toBe(normalizeTeamName('Houston Dynamo'));
      expect(normalizeTeamName('Nashville SC')).toBe(normalizeTeamName('Nashville'));
      expect(normalizeTeamName('Seattle Sounders FC')).toBe(normalizeTeamName('Seattle Sounders'));
      expect(normalizeTeamName('New York City FC')).toBe(normalizeTeamName('NYCFC'));
      expect(normalizeTeamName('Toronto FC')).toBe(normalizeTeamName('Toronto'));
      expect(normalizeTeamName('FC Dallas')).toBe(normalizeTeamName('Dallas'));
      expect(normalizeTeamName('FC Cincinnati')).toBe(normalizeTeamName('Cincinnati'));
      expect(normalizeTeamName('Columbus Crew')).toBe(normalizeTeamName('Columbus'));
    });

    it('handles J-League teams from production', () => {
      expect(normalizeTeamName('Avispa Fukuoka')).toBe(normalizeTeamName('A Fukuoka'));
      expect(normalizeTeamName('JEF United Ichihara-Chiba')).toBe(normalizeTeamName('JEF Utd Chiba'));
      expect(normalizeTeamName('Sanfrecce Hiroshima')).toBe(normalizeTeamName('Sanfreece'));
    });

    it('handles Turkish teams from production', () => {
      expect(normalizeTeamName('Fatih Karagümrük')).toBe(normalizeTeamName('Karagümrük'));
      expect(normalizeTeamName('Istanbul Basaksehir')).toBe(normalizeTeamName('Istanbul BB'));
      expect(normalizeTeamName('Genclerbirligi')).toBe(normalizeTeamName('Genclerbirli'));
      expect(normalizeTeamName('Gaziantep FK')).toBe(normalizeTeamName('Gaziantep'));
    });

    it('handles Argentine teams from production', () => {
      expect(normalizeTeamName('Vélez Sarsfield')).toBe(normalizeTeamName('Vélez'));
      expect(normalizeTeamName("Newell's Old Boys")).toBe(normalizeTeamName('Newells'));
      expect(normalizeTeamName('Talleres (Córdoba)')).toBe(normalizeTeamName('Talleres'));
      expect(normalizeTeamName('Unión (Santa Fe)')).toBe(normalizeTeamName('Unión (SF)'));
      expect(normalizeTeamName('Sarmiento (Junín)')).toBe(normalizeTeamName('Sarmiento (J)'));
      expect(normalizeTeamName('Racing Club')).toBe(normalizeTeamName('Racing'));
    });

    it('handles CL/EL teams from production', () => {
      expect(normalizeTeamName('Bodø/Glimt')).toBe(normalizeTeamName('Bodo/Glimt'));
      expect(normalizeTeamName('Qarabağ Ağdam')).toBe(normalizeTeamName('Qarabag'));
      expect(normalizeTeamName('SL Benfica')).toBe(normalizeTeamName('Benfica'));
      expect(normalizeTeamName('Sporting CP')).toBe(normalizeTeamName('Sporting'));
      expect(normalizeTeamName('Ferencvarosi TC')).toBe(normalizeTeamName('Ferencvaros'));
    });

    it('handles Portuguese teams from production', () => {
      expect(normalizeTeamName('FC Porto')).toBe(normalizeTeamName('Porto'));
      expect(normalizeTeamName('SL Benfica')).toBe(normalizeTeamName('Benfica'));
      expect(normalizeTeamName('Sporting CP')).toBe(normalizeTeamName('Sporting'));
      expect(normalizeTeamName('SC Braga')).toBe(normalizeTeamName('Braga'));
      expect(normalizeTeamName('Vitória SC')).toBe(normalizeTeamName('Guimaraes'));
      expect(normalizeTeamName('Famalicão')).toBe(normalizeTeamName('Famalicao'));
    });

    it('handles Championship teams from production', () => {
      expect(normalizeTeamName('Coventry City')).toBe(normalizeTeamName('Coventry'));
      expect(normalizeTeamName('Derby County')).toBe(normalizeTeamName('Derby'));
      expect(normalizeTeamName('Hull City')).toBe(normalizeTeamName('Hull'));
      expect(normalizeTeamName('Ipswich Town')).toBe(normalizeTeamName('Ipswich'));
      expect(normalizeTeamName('Leeds United')).toBe(normalizeTeamName('Leeds'));
      expect(normalizeTeamName('Leicester City')).toBe(normalizeTeamName('Leicester'));
      expect(normalizeTeamName('Luton Town')).toBe(normalizeTeamName('Luton'));
      expect(normalizeTeamName('Preston NE')).toBe(normalizeTeamName('Preston'));
      expect(normalizeTeamName('Oxford United')).toBe(normalizeTeamName('Oxford Utd'));
      expect(normalizeTeamName('Plymouth Argyle')).toBe(normalizeTeamName('Plymouth Arg'));
    });

    it('handles Brazilian teams from production', () => {
      expect(normalizeTeamName('Red Bull Bragantino')).toBe(normalizeTeamName('Bragantino'));
      expect(normalizeTeamName('Vasco da Gama')).toBe(normalizeTeamName('Vasco'));
      expect(normalizeTeamName('Grêmio')).toBe(normalizeTeamName('Gremio'));
    });
  });
});

describe('production data: cross-source consistency', () => {
  // Real matches from production where different sources used different names.
  // The match ID must be identical regardless of source.

  it('ScoreBat "Inter Milan vs Bodo-Glimt" links to FD "Inter vs Bodø/Glimt"', () => {
    const fd = canonicalMatchId('Inter', 'Bodø/Glimt', '2026-01-29', 'CL');
    const sb = canonicalMatchId('Inter Milan', 'Bodo-Glimt', '2026-01-29', 'CL');
    expect(fd).toBe(sb);
  });

  it('YouTube "Crvena Zvezda vs Lille" links to FD "Red Star vs Lille"', () => {
    const fd = canonicalMatchId('Red Star', 'Lille', '2025-12-11', 'EL');
    const yt = canonicalMatchId('Crvena Zvezda', 'Lille', '2025-12-11', 'EL');
    expect(fd).toBe(yt);
  });

  it('Reddit "Augsburg vs Koln" links to FD "FC Augsburg vs 1. FC Köln"', () => {
    const fd = canonicalMatchId('FC Augsburg', '1. FC Köln', '2025-12-15', 'BL1');
    const reddit = canonicalMatchId('Augsburg', 'Koln', '2025-12-15', 'BL1');
    expect(fd).toBe(reddit);
  });

  it('ScoreBat "RB Bragantino vs Atletico-PR" links to FD "Bragantino vs Paranaense"', () => {
    const fd = canonicalMatchId('Bragantino', 'Paranaense', '2025-10-05', 'BSA');
    const sb = canonicalMatchId('RB Bragantino', 'Atletico-PR', '2025-10-05', 'BSA');
    expect(fd).toBe(sb);
  });

  it('YouTube "KAIZER CHIEFS vs ORLANDO" links to FD "Kaizer Chiefs vs Orlando Pirates"', () => {
    const fd = canonicalMatchId('Kaizer Chiefs', 'Orlando Pirates', '2026-02-01', 'ZAP');
    const yt = canonicalMatchId('KAIZER CHIEFS', 'ORLANDO', '2026-02-01', 'ZAP');
    expect(fd).toBe(yt);
  });

  it('YouTube "FC Machida Zelvia vs JEF" links to FD "Machida Zelvia vs JEF Utd Chiba"', () => {
    const fd = canonicalMatchId('Machida Zelvia', 'JEF Utd Chiba', '2026-03-02', 'JJL');
    const yt = canonicalMatchId('FC Machida Zelvia', 'JEF', '2026-03-02', 'JJL');
    expect(fd).toBe(yt);
  });
});
