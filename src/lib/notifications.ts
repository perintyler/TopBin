import { logger } from '@topbin/observability';
import type { Env } from '../env';

export async function notifyNewUser(env: Env, email: string): Promise<void> {
  const apiKey = env.SELFPING_API_KEY;
  if (!apiKey) return;
  const time = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' });
  try {
    await fetch('https://www.selfping.com/api/sms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
      body: JSON.stringify({ message: '\u{1F195} ' + email + ' just signed in for the first time \u00b7 ' + time }),
    });
  } catch (err) {
    logger.error('notify_new_user_failed', err);
  }
}

export function notifyVisit(request: Request, env: Env, email: string | null): void {
  logger.info('visit', { user: email ?? 'anon', path: new URL(request.url).pathname });
}
