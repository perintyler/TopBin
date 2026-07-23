export { LEAGUE_MAP, COMPETITION_NAMES } from './types';
export type { MatchEvent, MatchStats, Highlight, MatchResult } from './types';

import { LEAGUE_MAP } from './types';

/**
 * Canonical match ID system for deterministic highlight↔match linking.
 *
 * Format: {competition_code}:{normalized_home}:{normalized_away}:{YYYY-MM-DD}
 * Example: PL:wolverhampton:liverpool:2026-02-22
 */

// Unified alias map — all variants map to one canonical short name.
export const CANONICAL_NAMES: Record<string, string> = {
  // England — Premier League
  'man united': 'manchester united',
  'man utd': 'manchester united',
  'manchester utd': 'manchester united',
  'man city': 'manchester city',
  'tottenham hotspur': 'tottenham',
  'spurs': 'tottenham',
  'wolverhampton wanderers': 'wolverhampton',
  'wolves': 'wolverhampton',
  'nottingham forest': 'nottingham',
  'forest': 'nottingham',
  "nott'ham forest": 'nottingham',
  'nottm forest': 'nottingham',
  'brighton and hove albion': 'brighton',
  'brighton & hove albion': 'brighton',
  'brighton hove albion': 'brighton',
  'west ham united': 'west ham',
  'afc bournemouth': 'bournemouth',
  'newcastle united': 'newcastle',
  'leeds united': 'leeds',
  'sunderland afc': 'sunderland',
  'sheffield united': 'sheffield utd',
  'sheffield utd': 'sheffield utd',
  'leicester city': 'leicester',
  'ipswich town': 'ipswich',
  'luton town': 'luton',
  'aston': 'aston villa',
  'villa': 'aston villa',
  'palace': 'crystal palace',
  'c palace': 'crystal palace',

  // England — Championship
  'middlesbrough': 'middlesbrough',
  'boro': 'middlesbrough',
  'west bromwich albion': 'west brom',
  'west bromwich': 'west brom',
  'charlton athletic': 'charlton',
  'swansea city': 'swansea',
  'hull city': 'hull',
  'derby county': 'derby',
  'coventry city': 'coventry',
  'stoke city': 'stoke',
  'cardiff city': 'cardiff',
  'bristol city': 'bristol city',
  'norwich city': 'norwich',
  'queens park rangers': 'qpr',
  'preston north end': 'preston',
  'preston ne': 'preston',
  'oxford united': 'oxford utd',
  'oxford utd': 'oxford utd',
  'plymouth argyle': 'plymouth',
  'plymouth arg': 'plymouth',
  'sheffield wednesday': 'sheffield wed',
  'sheffield wed': 'sheffield wed',

  // Spain (football-data.org uses "Atleti" for Atletico Madrid)
  'atletico madrid': 'atletico madrid',
  'atletico de madrid': 'atletico madrid',
  'club atletico de madrid': 'atletico madrid',
  'atleti': 'atletico madrid',
  'atletico': 'atletico madrid',
  'athletic bilbao': 'athletic bilbao',
  'athletic club': 'athletic bilbao',
  'athletic': 'athletic bilbao',
  'real betis balompie': 'real betis',
  'real betis': 'real betis',
  'betis': 'real betis',
  'barca': 'barcelona',
  'levante ud': 'levante',
  'celta vigo': 'celta',
  'celta de vigo': 'celta',
  'rc celta': 'celta',
  'rayo vallecano': 'rayo vallecano',
  'rayo': 'rayo vallecano',

  // France
  'paris saint-germain': 'paris saint germain',
  'paris saint germain': 'paris saint germain',
  'psg': 'paris saint germain',
  'paris sg': 'paris saint germain',
  'olympique marseille': 'marseille',
  'olympique de marseille': 'marseille',
  'olympique lyonnais': 'lyon',
  'olympique lyon': 'lyon',
  'stade rennais': 'rennes',
  'stade rennais 1901': 'rennes',
  'rennais': 'rennes',

  // Germany (football-data.org uses short forms: "Bayern", "Dortmund", etc.)
  '1 heidenheim 1846': 'heidenheim',
  '1 heidenheim': 'heidenheim',
  'borussia dortmund': 'dortmund',
  'borussia': 'dortmund',
  'bvb': 'dortmund',
  'borussia monchengladbach': 'monchengladbach',
  "m'gladbach": 'monchengladbach',
  'bayern munchen': 'bayern',
  'bayern munich': 'bayern',
  'bayern': 'bayern',
  'bayer 04 leverkusen': 'leverkusen',
  'bayer leverkusen': 'leverkusen',
  'rasenballsport leipzig': 'leipzig',
  'leipzig': 'leipzig',
  'eintracht frankfurt': 'frankfurt',
  'vfb stuttgart': 'stuttgart',
  'vfl wolfsburg': 'wolfsburg',
  'freiburg': 'freiburg',
  '1 koln': 'cologne',
  'koln': 'cologne',
  'cologne': 'cologne',
  '1 fc koln': 'cologne',
  'sv darmstadt 98': 'darmstadt',
  'darmstadt 98': 'darmstadt',
  'fortuna dusseldorf': 'f dusseldorf',
  'fortuna düsseldorf': 'f dusseldorf',
  'f düsseldorf': 'f dusseldorf',
  'hoffenheim': 'hoffenheim',
  'tsg hoffenheim': 'hoffenheim',
  '1899 hoffenheim': 'hoffenheim',
  'tsg 1899 hoffenheim': 'hoffenheim',
  '1860 munchen': '1860 munchen',
  'tsv 1860 munchen': '1860 munchen',

  // Italy
  'internazionale': 'inter',
  'inter milan': 'inter',
  'internazionale milano': 'inter',
  'milan': 'milan',
  'napoli': 'napoli',
  'roma': 'roma',
  'lazio': 'lazio',
  'juventus': 'juventus',
  'juve': 'juventus',
  'como': 'como 1907',
  'como 1907': 'como 1907',

  // Portugal
  'sporting cp': 'sporting',
  'sporting lisbon': 'sporting',
  'sporting clube de portugal': 'sporting',
  'sl benfica': 'benfica',
  'fc porto': 'porto',
  'vitoria': 'guimaraes',
  'vitoria sc': 'guimaraes',
  'vitoria guimaraes': 'guimaraes',
  'guimaraes': 'guimaraes',

  // Greece
  'olympiacos': 'olympiacos',
  'olympiakos': 'olympiacos',
  'olympiacos piraeus': 'olympiacos',

  // Netherlands
  'ajax amsterdam': 'ajax',
  'psv eindhoven': 'psv',
  'feyenoord rotterdam': 'feyenoord',

  // Scandinavia
  'malmo': 'malmo',
  'malmo ff': 'malmo',

  // Norway / Others
  'bodo glimt': 'bodo glimt',
  'bod glimt': 'bodo glimt',
  'bodo/glimt': 'bodo glimt',
  'bodoglimt': 'bodo glimt',
  'qarabag': 'qarabag agdam',
  'qarabag agdam': 'qarabag agdam',
  'viktoria plzen': 'viktoria plzen',
  'viktoria plzeň': 'viktoria plzen',
  'crvena zvezda': 'red star',
  'red star': 'red star',
  'red star belgrade': 'red star',

  // Serbia / Eastern Europe
  'ferencvaros': 'ferencvaros',
  'ferencváros': 'ferencvaros',
  'ferencvarosi tc': 'ferencvaros',
  'ferencvarosi': 'ferencvaros',

  // Scotland
  'dundee united': 'dundee united',

  // Japan — J-League
  'sanfreece': 'sanfrecce hiroshima',
  'sanfrecce hiroshima': 'sanfrecce hiroshima',
  'sanfreece hiroshima': 'sanfrecce hiroshima',
  'a fukuoka': 'avispa fukuoka',
  'avispa': 'avispa fukuoka',
  'avispa fukuoka': 'avispa fukuoka',
  'kyoto sanga': 'kyoto sanga',
  'kyoto': 'kyoto sanga',
  'jef utd chiba': 'jef united',
  'jef': 'jef united',
  'jef united': 'jef united',
  'machida zelvia': 'machida zelvia',

  // Czech Republic — city name translations
  'sparta prague': 'sparta praha',
  'sparta praha': 'sparta praha',
  'slavia prague': 'slavia praha',
  'slavia praha': 'slavia praha',

  // Poland — city name translations
  'legia warsaw': 'legia warszawa',
  'legia warszawa': 'legia warszawa',
  'rakow czestochowa': 'rakow',
  'rakow': 'rakow',
  'zaglebie l': 'zaglebie lubin',
  'zaglebie lubin': 'zaglebie lubin',
  'lechia gdansk': 'lechia gdansk',
  'arka gdynia': 'arka gdynia',

  // Turkey
  'fatih karagumruk': 'karagumruk',
  'fatih': 'karagumruk',
  'istanbul bb': 'istanbul basaksehir',
  'istanbul basaksehir fk': 'istanbul basaksehir',
  'basaksehir': 'istanbul basaksehir',
  'eyupspor': 'eyupspor',
  'genclerbirligi': 'genclerbirligi',
  'genclerbirli': 'genclerbirligi',

  // Germany — Bundesliga additional
  'fsv mainz 05': 'mainz',
  'mainz 05': 'mainz',
  '1 fsv mainz 05': 'mainz',
  'werder bremen': 'bremen',
  'sv werder bremen': 'bremen',
  'borussia mgladbach': 'monchengladbach',

  // Germany — 2./3. Bundesliga prefix normalization
  '1 kaiserslautern': 'kaiserslautern',
  '1 nurnberg': 'nurnberg',
  'eintracht braunschweig': 'braunschweig',
  'tsv eintracht braunschweig': 'braunschweig',
  'e braunschweig': 'braunschweig',
  'sv 07 elversberg': 'elversberg',
  '07 elversberg': 'elversberg',
  'hertha berlin': 'hertha',
  'hertha bsc': 'hertha',
  'd dresden': 'dynamo dresden',
  'dynamo dresden': 'dynamo dresden',

  // MLS — abbreviations
  'ny red bulls': 'new york red bulls',
  'new york red bulls': 'new york red bulls',
  'nycfc': 'new york city',
  'new york city': 'new york city',
  'lafc': 'los angeles fc',
  'los angeles fc': 'los angeles fc',
  'la galaxy': 'la galaxy',
  'los angeles galaxy': 'la galaxy',
  'galaxy': 'la galaxy',
  'charlotte fc': 'charlotte',
  'atlanta united': 'atlanta united',
  'atlanta': 'atlanta united',
  'columbus crew': 'columbus crew',
  'columbus': 'columbus crew',

  // South America
  'athletico-pr': 'athletico paranaense',
  'athletico paranaense': 'athletico paranaense',
  'atletico paranaense': 'athletico paranaense',
  'atletico pr': 'athletico paranaense',
  'paranaense': 'athletico paranaense',
  'red bull bragantino': 'bragantino',
  'rb bragantino': 'bragantino',
  'vasco da gama': 'vasco',
  'vasco': 'vasco',
  'cr vasco da gama': 'vasco',
  'nacional potosi': 'nacional potosi',
  'nacional potos': 'nacional potosi',
  'nac potosi': 'nacional potosi',
  'nac potos': 'nacional potosi',
  'independiente del valle': 'independiente del valle',

  // South Africa
  'orlando pirates': 'orlando pirates',
  'orlando': 'orlando pirates',
  'kaizer chiefs': 'kaizer chiefs',
  'mamelodi sundowns': 'mamelodi sundowns',
  'sundowns': 'mamelodi sundowns',
  'supersport united': 'supersport united',

  // Mexico
  'pumas': 'pumas unam',
  'pumas unam': 'pumas unam',

  // Japan (extended)
  'jef united ichihara chiba': 'jef united',
  'jef united chiba': 'jef united',
  'fc machida zelvia': 'machida zelvia',

  // Scotland
  'hibs': 'hibernian',
  'killie': 'kilmarnock',
  'hearts of midlothian': 'hearts',
  'heart of midlothian': 'hearts',
  'aberdeen': 'aberdeen',
  'st mirren': 'st mirren',
  'saint mirren': 'st mirren',
  'st johnstone': 'st johnstone',
  'saint johnstone': 'st johnstone',
  'ross county': 'ross county',

  // Netherlands — Eredivisie
  'az alkmaar': 'az alkmaar',
  'az': 'az alkmaar',
  'fc twente': 'twente',
  'twente enschede': 'twente',
  'sparta rotterdam': 'sparta rotterdam',
  'sparta': 'sparta rotterdam',
  'sc heerenveen': 'heerenveen',
  'go ahead eagles': 'go ahead eagles',
  'go ahead': 'go ahead eagles',
  'rkc waalwijk': 'rkc waalwijk',
  'fortuna sittard': 'fortuna sittard',
  'sittard': 'fortuna sittard',
  'nec nijmegen': 'nec nijmegen',
  'nec': 'nec nijmegen',
  'nac breda': 'nac breda',
  'nac': 'nac breda',
  'fc groningen': 'groningen',
  'fc volendam': 'volendam',
  'fc utrecht': 'utrecht',
  'willem ii': 'willem ii',

  // Germany — 2./3. Bundesliga (extended)
  'schalke 04': 'schalke',
  's04': 'schalke',
  'fc schalke 04': 'schalke',
  'hannover 96': 'hannover',
  'h96': 'hannover',
  'paderborn 07': 'paderborn',
  'sc paderborn 07': 'paderborn',
  'sc paderborn': 'paderborn',
  'greuther furth': 'greuther furth',
  'spvgg greuther furth': 'greuther furth',
  'karlsruher': 'karlsruhe',
  'karlsruher sc': 'karlsruhe',
  '1 fc nurnberg': 'nurnberg',
  'nuremberg': 'nurnberg',
  'sv elversberg': 'elversberg',
  '1 fc magdeburg': 'magdeburg',
  '1 magdeburg': 'magdeburg',
  'preussen munster': 'preussen munster',
  'sv waldhof mannheim': 'waldhof mannheim',
  'msv duisburg': 'duisburg',

  // South America — Argentina
  'velez sarsfield': 'velez sarsfield',
  'velez': 'velez sarsfield',
  'san lorenzo de almagro': 'san lorenzo',
  'ca san lorenzo': 'san lorenzo',
  'talleres cordoba': 'talleres',
  'ca talleres': 'talleres',
  'newells old boys': 'newells',
  'newells': 'newells',
  'rosario central': 'rosario central',
  'estudiantes de la plata': 'estudiantes',
  'estudiantes lp': 'estudiantes',
  'defensa y justicia': 'defensa y justicia',
  'argentinos juniors': 'argentinos juniors',
  'ca lanus': 'lanus',
  'godoy cruz': 'godoy cruz',
  'ca union': 'union',
  'union de santa fe': 'union',
  'union santa fe': 'union',
  'union sf': 'union',
  'sarmiento junin': 'sarmiento',
  'sarmiento j': 'sarmiento',
  'racing club': 'racing',
  'racing': 'racing',
  'ca platense': 'platense',
  'ca barracas central': 'barracas central',
  'ca tigre': 'tigre',
  'ca banfield': 'banfield',

  // South America — Chile
  'colo colo': 'colo colo',
  'universidad catolica': 'u catolica',
  'u catolica': 'u catolica',
  'universidad de chile': 'u de chile',
  'u de chile': 'u de chile',

  // South America — Colombia
  'atletico nacional': 'atletico nacional',
  'atl nacional': 'atletico nacional',
  'millonarios': 'millonarios',
  'deportivo cali': 'deportivo cali',
  'independiente santa fe': 'santa fe',
  'junior barranquilla': 'junior',
  'atletico junior': 'junior',

  // South America — Ecuador
  'ldu quito': 'ldu quito',
  'liga de quito': 'ldu quito',
  'barcelona sc': 'barcelona sc',
  'barcelona guayaquil': 'barcelona sc',

  // South America — Uruguay
  'ca penarol': 'penarol',
  'penarol': 'penarol',
  'club nacional de football': 'nacional montevideo',
  'nacional montevideo': 'nacional montevideo',

  // South America — Copa Sudamericana misc
  'deportivo tachira': 'deportivo tachira',
  'sporting cristal': 'sporting cristal',
  'universitario de deportes': 'universitario',
  'alianza lima': 'alianza lima',
  'the strongest': 'the strongest',
  'club bolivar': 'bolivar',

  // Korea — K-League
  'ulsan hyundai': 'ulsan',
  'ulsan hd': 'ulsan',
  'jeonbuk hyundai motors': 'jeonbuk',
  'jeonbuk motors': 'jeonbuk',
  'pohang steelers': 'pohang',
  'incheon united': 'incheon',
  'daegu': 'daegu',
  'gangwon': 'gangwon',
  'suwon': 'suwon',
  'seongnam': 'seongnam',
  'gimcheon sangmu': 'gimcheon sangmu',
};

// Suffixes/prefixes to strip during normalization
const STRIP_TOKENS = ['fc', 'fk', 'afc', 'sc', 'cf', 'ssc', 'sl', 'rb', 'ac', 'as', 'ud', 'sk', 'bsc', 'sfc'];

/**
 * Deterministic team name normalization.
 * 1. Lowercase
 * 2. Strip common suffixes/prefixes
 * 3. Apply alias map to canonical short name
 * 4. Strip non-alphanumeric except spaces
 * 5. Trim and collapse whitespace
 */
export function normalizeTeamName(name: string): string {
  let n = name.toLowerCase();

  // Transliterate common accented characters to ASCII
  n = n.replace(/ø/g, 'o').replace(/ð/g, 'd').replace(/ł/g, 'l').replace(/ß/g, 'ss');
  n = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  // Replace fancy quotes/apostrophes (U+2018, U+2019, backtick)
  n = n.replace(/[\u2018\u2019`]/g, "'");

  // Strip non-alphanumeric except spaces and apostrophes
  n = n.replace(/[^a-z0-9\s']/g, ' ');

  // Collapse whitespace
  n = n.replace(/\s+/g, ' ').trim();

  // Strip common tokens (only as whole words)
  for (const token of STRIP_TOKENS) {
    n = n.replace(new RegExp(`\\b${token}\\b`, 'g'), ' ');
  }
  n = n.replace(/\s+/g, ' ').trim();

  // Remove apostrophes for alias lookup
  const lookupName = n.replace(/'/g, '');

  // Check alias map
  if (CANONICAL_NAMES[lookupName]) {
    return CANONICAL_NAMES[lookupName];
  }
  // Also try with apostrophes intact
  if (CANONICAL_NAMES[n]) {
    return CANONICAL_NAMES[n];
  }

  // Strip remaining apostrophes from final output
  return lookupName;
}

/**
 * Maps a league display name to a competition code using LEAGUE_MAP.
 * Also handles common variations via substring matching.
 */
export function resolveCompetitionCode(league: string): string | null {
  if (!league) return null;

  // Direct lookup
  if (LEAGUE_MAP[league]) return LEAGUE_MAP[league];

  // Case-insensitive lookup
  const lower = league.toLowerCase();
  for (const [key, code] of Object.entries(LEAGUE_MAP)) {
    if (key.toLowerCase() === lower) return code;
  }

  // Substring match for common variations
  if (lower.includes('premier league')) return 'PL';
  if (lower.includes('la liga') || lower.includes('laliga') || lower.includes('primera division')) return 'PD';
  if (lower.includes('bundesliga')) return 'BL1';
  if (lower.includes('serie a')) return 'SA';
  if (lower.includes('ligue 1')) return 'FL1';
  if (lower.includes('champions league') || lower === 'ucl' || lower.startsWith('ucl ')) return 'CL';
  if ((lower.includes('europa league') || lower === 'uel' || lower.startsWith('uel ')) && !lower.includes('conference')) return 'EL';
  if (lower.includes('conference league') || lower === 'uecl' || lower.startsWith('uecl ')) return 'UECL';
  if (lower.includes('championship') || lower.includes('efl championship')) return 'ELC';
  if (lower.includes('eredivisie')) return 'DED';
  if (lower.includes('primeira liga') || lower.includes('liga portugal')) return 'PPL';
  if (lower.includes('copa libertadores') || lower.includes('conmebol libertadores')) return 'CLI';
  if (lower.includes('brasileiro') || lower.includes('brasileirão')) return 'BSA';
  if (lower.includes('superlig') || lower.includes('süper lig') || lower.includes('super lig') || lower.includes('turkish')) return 'TSL';
  if (lower.includes('ekstraklasa')) return 'EPL';
  if (lower.includes('czech first league') || lower.includes('czech liga')) return 'CFL';
  if (lower.includes('league one')) return 'EL1';
  if (lower.includes('2. bundesliga') || lower.includes('2.bundesliga')) return 'BL2';
  if (lower.includes('saudi pro league') || lower.includes('saudi professional league')) return 'SPL';
  if (lower.includes('betway premiership') || lower.includes('south african')) return 'SAPL';
  if (lower.includes('campeonato brasileiro') || lower.includes('serie a') && lower.includes('brasil')) return 'BSA';
  if (lower.includes('j1 league') || lower.includes('j-league') || lower.includes('meiji yasuda')) return 'JJL';
  if (lower.includes('primera division') && (lower.includes('mexico') || lower.includes('liga mx'))) return 'LMX';
  if (lower.includes('liga mx')) return 'LMX';
  if (lower.includes('3. liga') || lower.includes('3.liga') || lower.includes('3 liga')) return 'BL3';
  if (lower.includes('copa sudamericana')) return 'CSA';
  if (lower.includes('concacaf nations league')) return 'CONCACAF_NL';
  if (lower.includes('nations league')) return 'UNL';
  if (lower.includes('friendly') || lower.includes('international friendly')) return 'INT';
  if (lower.includes('world cup qual')) return 'WCQ';

  return null;
}

// Team → league inference for when league is unknown.
const TEAM_LEAGUE: Record<string, string> = {
  // Turkish Süper Lig
  'trabzonspor': 'TSL', 'galatasaray': 'TSL', 'fenerbahce': 'TSL', 'besiktas': 'TSL',
  'basaksehir': 'TSL', 'antalyaspor': 'TSL', 'karagumruk': 'TSL', 'kasimpasa': 'TSL',
  'konyaspor': 'TSL', 'sivasspor': 'TSL', 'alanyaspor': 'TSL', 'kayserispor': 'TSL',
  'rizespor': 'TSL', 'hatayspor': 'TSL', 'samsunspor': 'TSL', 'adana demirspor': 'TSL',
  'gaziantep': 'TSL', 'pendikspor': 'TSL', 'bodrumspor': 'TSL', 'eyupspor': 'TSL',
  'goztepe': 'TSL',
  // German 3. Bundesliga
  '1860 munchen': 'BL3', 'hallescher': 'BL3',
  'verl': 'BL3', 'saarbrucken': 'BL3', 'ingolstadt': 'BL3',
  // German Bundesliga (canonical names used by inferLeagueFromTeams)
  'mainz': 'BL1', 'bremen': 'BL1',
  // German 2. Bundesliga
  'dynamo dresden': 'BL2', 'darmstadt': 'BL2', 'hertha': 'BL2', 'kaiserslautern': 'BL2', 'elversberg': 'BL2',
  'greuther furth': 'BL2', 'paderborn': 'BL2', 'schalke': 'BL2', 'magdeburg': 'BL2',
  'braunschweig': 'BL2', 'nurnberg': 'BL2', 'karlsruhe': 'BL2', 'hannover': 'BL2',
  // J-League
  'vissel kobe': 'JJL', 'sanfrecce hiroshima': 'JJL', 'yokohama f marinos': 'JJL',
  'kawasaki frontale': 'JJL', 'urawa reds': 'JJL', 'kashima antlers': 'JJL',
  'cerezo osaka': 'JJL', 'nagoya grampus': 'JJL', 'gamba osaka': 'JJL',
  'machida zelvia': 'JJL', 'avispa': 'JJL', 'kyoto': 'JJL', 'jef': 'JJL',
  'tokyo verdy': 'JJL', 'fc tokyo': 'JJL', 'albirex niigata': 'JJL',
  // Argentine Liga Profesional
  'river plate': 'ASL', 'boca juniors': 'ASL', 'racing': 'ASL',
  'independiente': 'ASL', 'san lorenzo': 'ASL', 'velez sarsfield': 'ASL',
  'banfield': 'ASL', 'lanus': 'ASL', 'argentinos juniors': 'ASL',
  'talleres': 'ASL', 'godoy cruz': 'ASL', 'estudiantes': 'ASL',
  'defensa y justicia': 'ASL', 'union': 'ASL', 'colon': 'ASL',
  'rosario central': 'ASL', 'newells old boys': 'ASL', 'tigre': 'ASL',
  'platense': 'ASL', 'barracas central': 'ASL', 'sarmiento': 'ASL',
  // South African Premier League
  'kaizer chiefs': 'SAPL', 'orlando pirates': 'SAPL', 'mamelodi sundowns': 'SAPL',
  'supersport united': 'SAPL',
  // Scottish Premiership
  'celtic': 'SPL', 'rangers': 'SPL', 'aberdeen': 'SPL', 'dundee united': 'SPL',
  'hibernian': 'SPL', 'hearts': 'SPL', 'motherwell': 'SPL', 'st mirren': 'SPL',
  'kilmarnock': 'SPL', 'ross county': 'SPL', 'dundee': 'SPL', 'st johnstone': 'SPL',
  // Czech First League
  'sparta praha': 'CFL', 'slavia praha': 'CFL', 'viktoria plzen': 'CFL',
  // Polish Ekstraklasa
  'legia warszawa': 'EPL', 'lech poznan': 'EPL', 'rakow': 'EPL',
  'cracovia': 'EPL', 'piast gliwice': 'EPL', 'arka gdynia': 'EPL',
  'lechia gdansk': 'EPL', 'zaglebie lubin': 'EPL', 'gornik zabrze': 'EPL',
  'jagiellonia': 'EPL', 'wisla krakow': 'EPL', 'pogon szczecin': 'EPL',
  // Czech First League (additional)
  'dukla praha': 'CFL', 'banik ostrava': 'CFL', 'bohemians 1905': 'CFL',
  // Brazilian Serie A
  'bragantino': 'BSA', 'athletico paranaense': 'BSA', 'flamengo': 'BSA',
  'palmeiras': 'BSA', 'corinthians': 'BSA', 'sao paulo': 'BSA',
  'santos': 'BSA', 'fluminense': 'BSA', 'botafogo': 'BSA',
  'gremio': 'BSA', 'internacional': 'BSA', 'cruzeiro': 'BSA',
  'vasco': 'BSA', 'vasco da gama': 'BSA', 'bahia': 'BSA', 'fortaleza': 'BSA',
  // La Liga
  'celta': 'PD', 'rayo vallecano': 'PD', 'real betis': 'PD', 'athletic bilbao': 'PD',
  // Ligue 1
  'rennes': 'FL1',
  // Eredivisie
  'go ahead eagles': 'DED', 'fortuna sittard': 'DED', 'nec nijmegen': 'DED',
  'nac breda': 'DED', 'sparta rotterdam': 'DED',
  // Portuguese Primeira Liga
  'guimaraes': 'PPL',
  // English Championship
  'oxford utd': 'ELC', 'plymouth': 'ELC', 'sheffield wed': 'ELC',
  // MLS
  'inter miami': 'MLS', 'la galaxy': 'MLS', 'los angeles': 'MLS',
  'atlanta united': 'MLS', 'new york red bulls': 'MLS', 'new york city': 'MLS',
  'seattle sounders': 'MLS', 'portland timbers': 'MLS', 'austin': 'MLS',
  'nashville': 'MLS', 'columbus crew': 'MLS', 'cincinnati': 'MLS',
  'minnesota united': 'MLS', 'st louis city': 'MLS', 'charlotte': 'MLS',
};

/**
 * Infer competition code from team names when league is unknown.
 */
export function inferLeagueFromTeams(home: string, away: string): string | null {
  const h = normalizeTeamName(home);
  const a = normalizeTeamName(away);
  return TEAM_LEAGUE[h] || TEAM_LEAGUE[a] || null;
}

/**
 * Build a canonical match ID from pre-normalized inputs.
 */
export function canonicalMatchId(home: string, away: string, date: string, competitionCode: string): string {
  const h = normalizeTeamName(home);
  const a = normalizeTeamName(away);
  const d = date.split('T')[0]; // ensure just YYYY-MM-DD
  return `${competitionCode}:${h}:${a}:${d}`;
}

/**
 * Build canonical match ID from a highlight record.
 * Returns null if we can't determine the competition code.
 */
export function matchIdFromHighlight(h: {
  homeTeam: string;
  awayTeam: string;
  matchDate?: string;
  publishedAt: string;
  league?: string;
  leagueCode?: string;
}): string | null {
  const leagueCode = h.leagueCode || resolveCompetitionCode(h.league || '') || null;
  const teamCode = inferLeagueFromTeams(h.homeTeam, h.awayTeam);
  // Prefer team-based inference when it's available
  const code = teamCode || leagueCode;
  if (!code) return null;

  const date = h.matchDate || h.publishedAt?.split('T')[0];
  if (!date) return null;

  return canonicalMatchId(h.homeTeam, h.awayTeam, date, code);
}

/**
 * Build canonical match ID from a match record.
 */
export function matchIdFromMatch(m: {
  homeTeam: string;
  awayTeam: string;
  utcDate: string;
  competitionCode: string;
}): string {
  const date = m.utcDate.split('T')[0];
  return canonicalMatchId(m.homeTeam, m.awayTeam, date, m.competitionCode);
}

/**
 * Fuzzy team name comparison using canonical normalization.
 * Uses word-level overlap to avoid false positives like "Bristol City" matching "Manchester City".
 *
 * Single-word names (e.g. "inter", "sporting", "barcelona") only match via
 * canonical aliases — never via word containment — to prevent false positives
 * like "Inter Milan" matching "Inter Miami" or "Dundee" matching "Dundee United".
 */
export function namesMatch(a: string, b: string): boolean {
  const na = normalizeTeamName(a);
  const nb = normalizeTeamName(b);
  if (na === nb) return true;

  // Word-level containment: all words of the shorter name must appear in the longer name.
  // Only apply when the shorter name has 2+ words to prevent single-word false positives.
  const wordsA = na.split(/\s+/);
  const wordsB = nb.split(/\s+/);
  const [shorter, longer] = wordsA.length <= wordsB.length ? [wordsA, wordsB] : [wordsB, wordsA];
  if (shorter.length >= 2 && shorter.every(w => longer.includes(w))) return true;

  return false;
}
