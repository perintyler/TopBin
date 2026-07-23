import type { FotMobMatchDetails, FotMobMatchListEntry, FotMobClientOptions } from './types.js';

const DEFAULT_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BASE_URL = 'https://www.fotmob.com';

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export class FotMobClient {
  private userAgent: string;
  private delayMs: number;
  private lastRequestTime = 0;

  constructor(options?: FotMobClientOptions) {
    this.userAgent = options?.userAgent ?? DEFAULT_UA;
    this.delayMs = options?.delayMs ?? 2000;
  }

  private async throttle(): Promise<void> {
    const now = Date.now();
    const elapsed = now - this.lastRequestTime;
    if (elapsed < this.delayMs) await sleep(this.delayMs - elapsed);
    this.lastRequestTime = Date.now();
  }

  private async fetchPageProps<T>(path: string): Promise<T> {
    await this.throttle();
    const url = `${BASE_URL}${path}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': this.userAgent,
        'Accept': 'text/html',
      },
      redirect: 'follow',
    });
    if (!res.ok) throw new Error(`FotMob ${res.status}: ${url}`);
    const html = await res.text();
    const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) throw new Error(`No __NEXT_DATA__ found: ${url}`);
    const nd = JSON.parse(m[1]);
    return nd?.props?.pageProps as T;
  }

  async getMatchesByDate(date: string): Promise<FotMobMatchListEntry[]> {
    const formatted = date.replace(/-/g, '');
    const pp = await this.fetchPageProps<{ leagues?: Array<{ matches?: FotMobMatchListEntry[] }> }>(
      `/matches?date=${formatted}`,
    );
    const matches: FotMobMatchListEntry[] = [];
    for (const league of pp.leagues ?? []) {
      for (const match of league.matches ?? []) {
        matches.push(match);
      }
    }
    return matches;
  }

  async getMatchDetails(matchId: number | string): Promise<FotMobMatchDetails> {
    return this.fetchPageProps<FotMobMatchDetails>(`/match/${matchId}`);
  }

  async getLeagueFixtures(leagueId: number, slug?: string): Promise<unknown> {
    return this.fetchPageProps(`/leagues/${leagueId}/matches/${slug ?? 'overview'}`);
  }
}
