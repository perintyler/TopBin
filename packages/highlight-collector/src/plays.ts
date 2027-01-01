import { decode } from 'jpeg-js';
import type { TwitterHighlight } from '@topbin/twitter';
import { namesMatch } from '@topbin/matching';
import type { Match } from './types';

// A club timeline is full of promos, celebrations, interviews and historical clips.
// A caption alone never qualifies a video for the swipe feed.
const offPitch = /\b(?:best\s*of|on this day|otd|last time|throwback|years? ago|remember|birthday|classic|training|warm[ -]?up|practice|pre[ -]?match|post[ -]?match|interview|reacts?|reactions?|thoughts|fans?|supporters?|celebrat\w*|thank\w*|challenge accepted|behind the scenes|player of the match|top \d+|season so far|in (?:[a-z]+|\d+) (?:games|matches)|academy|u-?\d{2}s?|pl2|arrivals?|goal of the (?:month|season|year)|giveaway|tickets?|press conference|gameplay|simulation|predictions?|podcast|highlights? show)\b|🎙|🗣/i;
const action = /\b(?:go+a+l+s?|gol(?:azo|es)?|nets?|scores?|scoring|saves?|saved|stop|block|arrowed in|giving us the lead|makes no mistakes|clearance|denies|assists?|volley|header|heads home|strikes?|screamer|stunner|free[ -]?kick|penalt(?:y|ies)|from the spot|equalis(?:er|es)|equaliz(?:er|es)|opener|winner|brace|hat[ -]?trick|finish(?:es|ing)?|counter|rocket|scoresheet|nods? home|back stick|leveller|drill it home|dragging us level|at the double|no getting past|last.minute drama|backheel|tackle|dribbl\w*|close control|offside trap|smashes home|smashed home|blasts it home|switch|back to front|breakthrough|takes the lead|team move|right place|breaks? the deadlock)\b|⚽|🧤|➡|🎯/i;

export function playCandidate(title: string, seconds?: number): boolean {
  const text = title.replace(/https?:\/\/\S+/g, '');
  return !!seconds && seconds >= 8 && seconds <= 60 && !offPitch.test(text)
    && !/\b(?:rewind|back in (?:[A-Za-z]+ )?20\d\d|hear from|watch all|memories|training ground|from the archives)\b|تدريبات|مؤتمر|جماهير|entrevista|treino/i.test(text)
    && (action.test(text) || /هدف|تصدي|تصدّ|تسديدة|مهارة|\b(?:golos?|golaço|defesa|remate)\b/i.test(text));
}

// Never spend a timeline request on a club whose every post would fail fixtureForPost.
// League accounts can cover any fixture. Rotate the eligible set on busy match days.
export function hasRecentFixture(matches: Match[], now: number, club?: string): boolean {
  return matches.some(m => {
    const elapsed = now - Date.parse(m.utc_date);
    return elapsed >= 0 && elapsed <= 144 * 3600_000 && ['FINISHED', 'LIVE'].includes(m.status)
      && (!club || namesMatch(club, m.home_team) || namesMatch(club, m.away_team));
  });
}

export function fixtureForPost(post: TwitterHighlight, matches: Match[], club?: string): Match | undefined {
  if (post.sourceAccount?.toLowerCase() === 'skybetchamp') {
    // League posts often name the scorer or tag one club. Require unique evidence.
    const words = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z]+/).filter(Boolean);
    const caption = words(post.title.replace(/https?:\/\/\S+/g, ''));
    const possible = matches.filter(m => {
      const age = Date.parse(post.publishedAt) - Date.parse(m.utc_date);
      if (m.competition_code !== 'ELC' || !['FINISHED','LIVE'].includes(m.status) || !(age >= 0 && age <= 48 * 3600_000)) return false;
      if (club) return namesMatch(club, m.home_team) || namesMatch(club, m.away_team);
      try {
        const events = JSON.parse((m as Match & { events?: string }).events || '[]');
        return events.some((e: { type: string; player: string }) => {
          if (e.type !== 'goal' || typeof e.player !== 'string') return false;
          const name = words(e.player);
          return name.length >= 2 && name.every(part => caption.includes(part));
        });
      } catch { return false; }
    });
    return possible.length === 1 ? possible[0] : undefined;
  }
  const teams = [post.homeTeam, post.awayTeam].filter(t => t && t !== 'Unknown');
  if (!teams.length && !club) return;
  const candidates = matches.filter(m => {
    const elapsed = Date.parse(post.publishedAt) - Date.parse(m.utc_date);
    if (!(elapsed >= 0 && elapsed <= 48 * 3600_000) || !['FINISHED','LIVE'].includes(m.status)) return false;
    const involved = (team: string) => namesMatch(team, m.home_team) || namesMatch(team, m.away_team);
    if (club && !involved(club)) return false;
    if (teams.length < 2) return teams.every(involved);
    return (namesMatch(teams[0], m.home_team) && namesMatch(teams[1], m.away_team)) ||
      (namesMatch(teams[1], m.home_team) && namesMatch(teams[0], m.away_team));
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

/** Look for turf across the frame, not just a green shirt or a strip below a studio panel. */
export function showsPitch({ width, height, data }: { width: number; height: number; data: Uint8Array }): boolean {
  const cols = [0,0,0];
  let pixels = 0;
  for (let y = 0; y < height; y += 3) {
    for (let x = 0; x < width; x += 3) {
      const i = (y * width + x) * 4;
      const r = data[i], g = data[i+1], b = data[i+2];
      pixels++;
      if (g > 50 && g > r * 1.02 && g > b * 1.22 && r > b * 0.8) cols[Math.floor(x * 3 / width)]++;
    }
  }
  return Math.min(...cols) > pixels * .055 && cols.reduce((a,b) => a+b, 0) > pixels * .33;
}

export async function pitchPreview(url?: string): Promise<boolean> {
  if (!url || !/^https:\/\/pbs\.twimg\.com\/[\w/-]+\.jpe?g$/i.test(url)) return false;
  const thumbnail = url.replace(/\.jpe?g$/i, '?format=jpg&name=small');
  const response = await fetch(thumbnail, {
    headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'image/jpeg' },
    redirect: 'manual', signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error('Thumbnail HTTP ' + response.status);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > 512_000) return false;
  return showsPitch(decode(bytes, { useTArray: true, maxResolutionInMP: 1, maxMemoryUsageInMB: 24 }));
}

export function isSinglePlay(
  video: { headline: string; coverageType?: string; duration?: number; geoRestrictions?: string[] },
  url?: string,
): boolean {
  if (!url || video.geoRestrictions?.length || /_ONLY\b/i.test(url)) return false;
  if (!video.duration || video.duration < 8 || video.duration > 60 || offPitch.test(video.headline)) return false;
  if (/\b(?:explains|debate|analysis|discuss|why|should|could|recap|full match)\b/i.test(video.headline)) return false;
  return video.coverageType === 'OnePlay' || (video.coverageType === 'Highlight' && action.test(video.headline));
}
