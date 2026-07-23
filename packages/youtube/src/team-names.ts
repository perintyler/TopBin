/**
 * Lightweight team name normalization for matching YouTube video titles to matches.
 * Adapted from @topbin/matching — kept standalone so this package has no deps.
 */

const CANONICAL_NAMES: Record<string, string> = {
  // England
  'man united': 'manchester united', 'man utd': 'manchester united', 'manchester utd': 'manchester united',
  'man city': 'manchester city',
  'tottenham hotspur': 'tottenham', 'spurs': 'tottenham',
  'wolverhampton wanderers': 'wolverhampton', 'wolves': 'wolverhampton',
  'nottingham forest': 'nottingham', 'forest': 'nottingham', "nott'ham forest": 'nottingham', 'nottm forest': 'nottingham',
  'brighton and hove albion': 'brighton', 'brighton & hove albion': 'brighton', 'brighton hove albion': 'brighton',
  'west ham united': 'west ham',
  'afc bournemouth': 'bournemouth',
  'newcastle united': 'newcastle',
  'leeds united': 'leeds',
  'leicester city': 'leicester',
  'ipswich town': 'ipswich',
  'aston': 'aston villa', 'villa': 'aston villa',
  'palace': 'crystal palace', 'c palace': 'crystal palace',
  // Spain
  'atletico madrid': 'atletico', 'atletico de madrid': 'atletico', 'club atletico de madrid': 'atletico',
  'atleti': 'atletico', 'atletico': 'atletico',
  'athletic bilbao': 'athletic bilbao', 'athletic club': 'athletic bilbao',
  'real betis balompie': 'real betis',
  'barca': 'barcelona',
  // France
  'paris saint-germain': 'paris saint germain', 'paris saint germain': 'paris saint germain',
  'psg': 'paris saint germain', 'paris sg': 'paris saint germain',
  'olympique marseille': 'marseille', 'olympique de marseille': 'marseille',
  'olympique lyonnais': 'lyon', 'olympique lyon': 'lyon',
  // Germany
  'borussia dortmund': 'dortmund', 'bvb': 'dortmund',
  'borussia monchengladbach': 'monchengladbach', "m'gladbach": 'monchengladbach',
  'bayern munchen': 'bayern', 'bayern munich': 'bayern', 'bayern': 'bayern',
  'bayer 04 leverkusen': 'leverkusen', 'bayer leverkusen': 'leverkusen',
  'rasenballsport leipzig': 'leipzig', 'leipzig': 'leipzig',
  'eintracht frankfurt': 'frankfurt',
  'vfb stuttgart': 'stuttgart', 'vfl wolfsburg': 'wolfsburg',
  // Italy
  'internazionale': 'inter', 'inter milan': 'inter',
  'juventus': 'juventus', 'juve': 'juventus',
  // Portugal
  'sporting cp': 'sporting', 'sporting lisbon': 'sporting',
  'sl benfica': 'benfica', 'fc porto': 'porto',
  // Netherlands
  'ajax amsterdam': 'ajax', 'psv eindhoven': 'psv', 'feyenoord rotterdam': 'feyenoord',
  // MLS
  'ny red bulls': 'new york red bulls', 'nycfc': 'new york city', 'new york city': 'new york city',
  'lafc': 'los angeles fc', 'los angeles fc': 'los angeles fc',
  'la galaxy': 'la galaxy', 'los angeles galaxy': 'la galaxy', 'galaxy': 'la galaxy',
  'charlotte fc': 'charlotte',
};

const STRIP_TOKENS = ['fc', 'fk', 'afc', 'sc', 'cf', 'ssc', 'sl', 'rb', 'ac', 'as', 'ud', 'sk', 'bsc', 'sfc'];

export function normalizeTeamName(name: string): string {
  let n = name.toLowerCase();
  n = n.replace(/ø/g, 'o').replace(/ð/g, 'd').replace(/ł/g, 'l').replace(/ß/g, 'ss');
  n = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  n = n.replace(/[''`]/g, "'");
  n = n.replace(/[^a-z0-9\s']/g, ' ');
  n = n.replace(/\s+/g, ' ').trim();

  for (const token of STRIP_TOKENS) {
    n = n.replace(new RegExp(`\\b${token}\\b`, 'g'), ' ');
  }
  n = n.replace(/\s+/g, ' ').trim();

  const lookupName = n.replace(/'/g, '');
  if (CANONICAL_NAMES[lookupName]) return CANONICAL_NAMES[lookupName];
  if (CANONICAL_NAMES[n]) return CANONICAL_NAMES[n];
  return lookupName;
}

/** Check if two team names refer to the same team */
export function namesMatch(a: string, b: string): boolean {
  const na = normalizeTeamName(a);
  const nb = normalizeTeamName(b);
  if (na === nb) return true;

  // Word-level containment: all words of the shorter name must appear in the longer name
  const wordsA = na.split(/\s+/);
  const wordsB = nb.split(/\s+/);
  const [shorter, longer] = wordsA.length <= wordsB.length ? [wordsA, wordsB] : [wordsB, wordsA];
  if (shorter.length > 0 && shorter.every(w => longer.includes(w))) return true;

  return false;
}

// Build reverse map: canonical name -> all aliases (including itself)
const CANONICAL_TO_ALIASES = new Map<string, string[]>();
for (const [alias, canonical] of Object.entries(CANONICAL_NAMES)) {
  if (!CANONICAL_TO_ALIASES.has(canonical)) CANONICAL_TO_ALIASES.set(canonical, [canonical]);
  const list = CANONICAL_TO_ALIASES.get(canonical)!;
  if (!list.includes(alias)) list.push(alias);
}

/** Lowercases and strips non-alphanumeric (except spaces) from a string */
function simplify(s: string): string {
  let n = s.toLowerCase();
  n = n.replace(/ø/g, 'o').replace(/ð/g, 'd').replace(/ł/g, 'l').replace(/ß/g, 'ss');
  n = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  n = n.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  return n;
}

/** Check if a video title contains a team name (checking all known aliases) */
export function titleContainsTeam(title: string, team: string): boolean {
  const simpleTitle = simplify(title);
  const normTeam = normalizeTeamName(team);

  // Direct check: does title contain the canonical name?
  if (simpleTitle.includes(normTeam)) return true;

  // Check all aliases that map to the same canonical name (both raw and simplified forms)
  const aliases = CANONICAL_TO_ALIASES.get(normTeam);
  if (aliases) {
    for (const alias of aliases) {
      if (simpleTitle.includes(alias)) return true;
      const simplified = simplify(alias);
      if (simplified !== alias && simpleTitle.includes(simplified)) return true;
    }
  }

  // Also check if the raw team name (lowered) appears
  const rawTeam = simplify(team);
  if (rawTeam !== normTeam && simpleTitle.includes(rawTeam)) return true;

  return false;
}
