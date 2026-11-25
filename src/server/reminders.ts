import type { FastifyInstance } from 'fastify';
import type { ReminderSettings } from '../domain/reminders.ts';
import type { ReminderStore } from './reminder-store.ts';

export const chromePushOrigin = 'https://fcm.googleapis.com';
const inactivityMs = 7 * 24 * 60 * 60 * 1000;
const checkIntervalMs = 5 * 60 * 1000;
const pushTtlSeconds = 5 * 60;

export interface ReminderOptions {
  publicKey: string;
  send: (endpoint: string, ttlSeconds: number) => Promise<void | { kind: 'retry'; after?: string } | { kind: 'expired' }>;
}

function chromeEndpoint(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4096) return null;

  const url = URL.parse(value);
  if (url?.origin !== chromePushOrigin ||
      url.username || url.password || url.search || url.hash ||
      !/^\/(fcm\/send|wp)\/[A-Za-z0-9_:.-]+$/.test(url.pathname)) return null;

  return url.href;
}

function retryTime(now: number, retryAfter = ''): number {
  const requested = /^\d+$/.test(retryAfter) ? now + Number(retryAfter) * 1000 : Date.parse(retryAfter);
  return Math.min(Number.MAX_SAFE_INTEGER, Math.max(now + checkIntervalMs, requested || 0));
}

export function registerReminders(
  app: FastifyInstance,
  store: ReminderStore,
  now: () => Date,
  options?: ReminderOptions,
) {
  app.get('/api/reminders', (): ReminderSettings => ({
    publicKey: options?.publicKey ?? null,
    enabled: store.isEnabled(),
  }));

  app.put<{ Body: { endpoint?: unknown } }>('/api/reminders', (request, reply) => {
    if (!options) return reply.code(503).send({ message: 'Reminders are unavailable.' });

    const endpoint = chromeEndpoint(request.body?.endpoint);
    if (!endpoint) return reply.code(400).send({ message: 'A Chrome push subscription is required.' });

    store.enable(endpoint);
    return reply.code(204).send();
  });

  app.delete('/api/reminders', (_request, reply) => {
    store.disable();
    return reply.code(204).send();
  });

  let timer: ReturnType<typeof setInterval> | undefined;
  let pending: Promise<void> | undefined;
  if (options) {
    const send = options.send;
    const check = async () => {
      const checkedAt = now().getTime();
      const dueBy = new Date(checkedAt - inactivityMs).toISOString();
      const claim = store.claim(dueBy, checkedAt);
      if (!claim) return;

      const result = await send(claim.endpoint, pushTtlSeconds);
      if (result?.kind === 'retry') store.retry(claim.activityKey, retryTime(now().getTime(), result.after));
      if (result?.kind === 'expired') store.expire(claim.subscriptionId);
    };

    function scheduleCheck() {
      pending ??= check()
        .catch(() => app.log.warn('Could not send the inactivity reminder.'))
        .finally(() => { pending = undefined; });
    }

    app.addHook('onReady', async () => {
      scheduleCheck();
      timer = setInterval(scheduleCheck, checkIntervalMs).unref();
    });
  }

  return async () => {
    clearInterval(timer);
    await pending;
  };
}
