import type {
  SofaEvent,
  SofaStatPeriod,
  SofaIncident,
  SofaClientOptions,
} from './types.js';

const DEFAULT_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BASE_URL = 'https://api.sofascore.com/api/v1';

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export class SofaScoreClient {
  private userAgent: string;
  private delayMs: number;
  private lastRequestTime = 0;

  constructor(options?: SofaClientOptions) {
    this.userAgent = options?.userAgent ?? DEFAULT_UA;
    this.delayMs = options?.delayMs ?? 2000;
  }

  private async request<T>(path: string): Promise<T> {
    const now = Date.now();
    const elapsed = now - this.lastRequestTime;
    if (elapsed < this.delayMs) await sleep(this.delayMs - elapsed);
    this.lastRequestTime = Date.now();

    const url = `${BASE_URL}${path}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': this.userAgent,
        'Accept': 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`Sofascore API ${res.status}: ${url}`);
    }
    return res.json() as Promise<T>;
  }

  async getScheduledEvents(date: string): Promise<SofaEvent[]> {
    const data = await this.request<{ events?: SofaEvent[] }>(
      `/sport/football/scheduled-events/${date}`,
    );
    return data.events ?? [];
  }

  async getEvent(eventId: number): Promise<SofaEvent> {
    const data = await this.request<{ event: SofaEvent }>(`/event/${eventId}`);
    return data.event;
  }

  async getStatistics(eventId: number): Promise<SofaStatPeriod[]> {
    const data = await this.request<{ statistics?: SofaStatPeriod[] }>(
      `/event/${eventId}/statistics`,
    );
    return data.statistics ?? [];
  }

  async getIncidents(eventId: number): Promise<SofaIncident[]> {
    const data = await this.request<{ incidents?: SofaIncident[] }>(
      `/event/${eventId}/incidents`,
    );
    return data.incidents ?? [];
  }

  async getLineups(eventId: number): Promise<unknown> {
    return this.request(`/event/${eventId}/lineups`);
  }
}
