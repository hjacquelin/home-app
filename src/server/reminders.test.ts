import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, expect, it, vi } from 'vitest';
import { createApp } from './app.ts';
import type { ReminderOptions } from './reminders.ts';

const publicKey = 'test-public-key';
const endpoint = 'https://fcm.googleapis.com/fcm/send/pixel-subscription';
const apps = new Set<FastifyInstance>();
const directories: string[] = [];

function persistentDatabase() {
  const directory = mkdtempSync(join(tmpdir(), 'home-reminders-'));
  directories.push(directory);
  return join(directory, 'home.sqlite');
}

function openApp(databasePath: string, now = () => new Date(), send: ReminderOptions['send'] = async () => {}) {
  const app = createApp({ databasePath, now, reminders: { publicKey, send } });
  apps.add(app);
  return app;
}

async function closeApp(app: FastifyInstance) {
  await app.close();
  apps.delete(app);
}

afterEach(async () => {
  for (const app of apps) await closeApp(app);
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true });
  vi.useRealTimers();
});

function enableReminders(app: FastifyInstance, subscriptionEndpoint = endpoint) {
  return app.inject({ method: 'PUT', url: '/api/reminders', payload: { endpoint: subscriptionEndpoint } });
}

async function saveCapture(app: FastifyInstance, topicId?: string) {
  const saved = await app.inject({
    method: 'POST',
    url: topicId ? `/api/topics/${topicId}/captures` : '/api/captures',
    payload: { requestId: randomUUID(), text: 'a private thought' },
  });
  expect(saved.statusCode).toBe(201);
  return saved.json().id;
}

it('keeps the Pixel reminder opt-in across restarts and can remove it', async () => {
  const database = persistentDatabase();
  const first = openApp(database);
  expect((await first.inject('/api/reminders')).json()).toEqual({ publicKey, enabled: false });
  expect((await enableReminders(first)).statusCode).toBe(204);
  await closeApp(first);

  const reopened = openApp(database);
  expect((await reopened.inject('/api/reminders')).json()).toEqual({ publicKey, enabled: true });
  expect((await reopened.inject({ method: 'DELETE', url: '/api/reminders' })).statusCode).toBe(204);
  expect((await reopened.inject('/api/reminders')).json()).toEqual({ publicKey, enabled: false });
});

it('catches up at startup at seven elapsed days and only sends with an opt-in', async () => {
  const database = persistentDatabase();
  let now = new Date('2026-10-25T10:00:00.000Z');
  const send = vi.fn<ReminderOptions['send']>(async () => {});
  const first = openApp(database, () => now, send);
  await saveCapture(first);
  await closeApp(first);

  now = new Date('2026-11-01T09:59:59.999Z');
  const justBefore = openApp(database, () => now, send);
  await enableReminders(justBefore);
  await closeApp(justBefore);
  expect(send).not.toHaveBeenCalled();

  now = new Date('2026-11-01T10:00:00.000Z');
  const onTime = openApp(database, () => now, send);
  await onTime.ready();
  expect(send.mock.calls).toEqual([[endpoint, 300]]);
});

it('leaves a seven-day inactivity period silent until a Chrome subscription is registered', async () => {
  const database = persistentDatabase();
  let now = new Date('2026-11-01T14:00:00.000Z');
  const send = vi.fn<ReminderOptions['send']>(async () => {});
  const first = openApp(database, () => now, send);
  await saveCapture(first);
  await enableReminders(first);
  expect((await first.inject({ method: 'DELETE', url: '/api/reminders' })).statusCode).toBe(204);
  await closeApp(first);

  now = new Date('2026-11-09T14:00:00.000Z');
  const due = openApp(database, () => now, send);
  expect((await enableReminders(due, 'https://other.example/push')).statusCode).toBe(400);
  await closeApp(due);
  expect(send).not.toHaveBeenCalled();
});

it('sends once across overlapping startup checks, later checks, and another restart', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const database = persistentDatabase();
  let now = new Date('2026-11-01T14:00:00.000Z');
  const first = openApp(database, () => now);
  await saveCapture(first);
  await enableReminders(first);
  await closeApp(first);

  const inFlight = Promise.withResolvers<void>();
  const send = vi.fn<ReminderOptions['send']>(() => inFlight.promise);
  now = new Date('2026-11-09T14:00:00.000Z');
  const awake = openApp(database, () => now, send);
  const other = openApp(database, () => now, send);
  await Promise.all([awake.ready(), other.ready()]);

  try {
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    expect(send).toHaveBeenCalledExactlyOnceWith(endpoint, 300);
  } finally {
    inFlight.resolve();
  }

  await closeApp(awake);
  await closeApp(other);
  const restart = openApp(database, () => now, send);
  await restart.ready();
  expect(send).toHaveBeenCalledTimes(1);
});

it('starts a new inactivity period after a deliberate revisit and after saving a related Capture', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  let now = new Date('2026-11-01T14:00:00.000Z');
  const send = vi.fn<ReminderOptions['send']>(async () => {});
  const app = openApp(':memory:', () => now, send);
  const topicId = await saveCapture(app);
  await enableReminders(app);

  now = new Date('2026-11-08T14:00:00.000Z');
  await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
  expect(send).toHaveBeenCalledTimes(1);

  now = new Date('2026-11-10T09:00:00.000Z');
  const revisit = await app.inject({ method: 'POST', url: `/api/topics/${topicId}/revisit` });
  expect(revisit.statusCode).toBe(204);
  now = new Date('2026-11-17T08:59:59.999Z');
  await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
  expect(send).toHaveBeenCalledTimes(1);

  now = new Date('2026-11-17T09:00:00.000Z');
  await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
  expect(send).toHaveBeenCalledTimes(2);

  now = new Date('2026-11-18T12:30:00.000Z');
  await saveCapture(app, topicId);
  now = new Date('2026-11-25T12:30:00.000Z');
  await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
  expect(send).toHaveBeenCalledTimes(3);
});

it.each(['900', 'Sun, 08 Nov 2026 14:15:00 GMT'])('honors Retry-After %s across a restart', async after => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const database = persistentDatabase();
  let now = new Date('2026-11-01T14:00:00.000Z');
  const send = vi.fn<ReminderOptions['send']>(async () => {})
    .mockResolvedValueOnce({ kind: 'retry', after });
  const first = openApp(database, () => now, send);
  await saveCapture(first);
  await enableReminders(first);

  now = new Date('2026-11-08T14:00:00.000Z');
  await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
  expect(send).toHaveBeenCalledTimes(1);
  await closeApp(first);

  now = new Date('2026-11-08T14:10:00.000Z');
  const reopened = openApp(database, () => now, send);
  await reopened.ready();
  expect(send).toHaveBeenCalledTimes(1);

  now = new Date('2026-11-08T14:15:00.000Z');
  await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
  expect(send.mock.calls).toEqual([[endpoint, 300], [endpoint, 300]]);
  now = new Date('2026-11-08T14:20:00.000Z');
  await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
  expect(send).toHaveBeenCalledTimes(2);
});

it('cannot enable reminders without a configured push service', async () => {
  const app = createApp({ databasePath: ':memory:' });
  apps.add(app);
  expect((await enableReminders(app)).statusCode).toBe(503);
  expect((await app.inject('/api/reminders')).json()).toEqual({ publicKey: null, enabled: false });
});

it('removes a permanently rejected subscription', async () => {
  const database = persistentDatabase();
  let now = new Date('2026-11-01T14:00:00.000Z');
  const send = vi.fn<ReminderOptions['send']>(async () => ({ kind: 'expired' }));
  const first = openApp(database, () => now, send);
  await saveCapture(first);
  await enableReminders(first);
  await closeApp(first);

  now = new Date('2026-11-08T14:00:00.000Z');
  const due = openApp(database, () => now, send);
  await due.ready();
  await closeApp(due);

  const reopened = openApp(database, () => now, send);
  expect((await reopened.inject('/api/reminders')).json()).toEqual({ publicKey, enabled: false });
  expect(send).toHaveBeenCalledTimes(1);
});

it('keeps the claim across a restart when push acceptance is uncertain', async () => {
  const database = persistentDatabase();
  let now = new Date('2026-11-01T14:00:00.000Z');
  const send = vi.fn<ReminderOptions['send']>(async () => {})
    .mockRejectedValueOnce(new Error('Push response timed out'));
  const first = openApp(database, () => now, send);
  await saveCapture(first);
  await enableReminders(first);
  await closeApp(first);

  now = new Date('2026-11-08T14:00:00.000Z');
  const due = openApp(database, () => now, send);
  await due.ready();
  await closeApp(due);
  expect(send).toHaveBeenCalledTimes(1);

  now = new Date('2026-11-09T14:00:00.000Z');
  const reopened = openApp(database, () => now, send);
  expect((await reopened.inject('/api/reminders')).json()).toEqual({ publicKey, enabled: true });
  expect(send).toHaveBeenCalledTimes(1);
});

it('waits for the first deliberate activity even when the subscription has existed for weeks', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  let now = new Date('2026-11-01T14:00:00.000Z');
  const send = vi.fn<ReminderOptions['send']>(async () => {});
  const app = openApp(':memory:', () => now, send);
  const warn = vi.spyOn(app.log, 'warn');
  expect((await enableReminders(app)).statusCode).toBe(204);

  now = new Date('2026-11-22T14:00:00.000Z');
  await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
  expect(send).not.toHaveBeenCalled();

  await saveCapture(app);
  now = new Date('2026-11-29T14:00:00.000Z');
  await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
  expect(send).toHaveBeenCalledExactlyOnceWith(endpoint, 300);
  expect(warn).not.toHaveBeenCalled();
});

it.each(['30', 'invalid', 'Sun, 08 Nov 2026 14:01:00 GMT'])(
  'waits at least five minutes when push requests retry-after %s',
  async after => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let now = new Date('2026-11-01T14:00:00.000Z');
    const send = vi.fn<ReminderOptions['send']>(async () => {})
      .mockResolvedValueOnce({ kind: 'retry', after });
    const app = openApp(':memory:', () => now, send);
    await saveCapture(app);
    await enableReminders(app);

    now = new Date('2026-11-08T14:00:00.000Z');
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    expect(send).toHaveBeenCalledTimes(1);

    now = new Date('2026-11-08T14:04:59.999Z');
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    expect(send).toHaveBeenCalledTimes(1);

    now = new Date('2026-11-08T14:05:00.000Z');
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    expect(send).toHaveBeenCalledTimes(2);
  },
);

it.each([
  null, 'malformed', 'http://fcm.googleapis.com/wp/pixel',
  'https://user@fcm.googleapis.com/wp/pixel',
  'https://:password@fcm.googleapis.com/wp/pixel',
  'https://fcm.googleapis.com/wp/pixel?data=1',
  'https://fcm.googleapis.com/wp/pixel#fragment',
  'https://fcm.googleapis.com/other/wp/pixel',
  'https://fcm.googleapis.com/wp/pixel/extra',
  'https://fcm.googleapis.com/wp/' + 'a'.repeat(4096),
])('rejects invalid subscriptions without enabling reminders (%#)', async invalid => {
  const app = openApp(':memory:');
  const response = await app.inject({ method: 'PUT', url: '/api/reminders', payload: { endpoint: invalid } });
  expect(response.statusCode).toBe(400);
  expect(response.json()).toEqual({ message: 'A Chrome push subscription is required.' });
  expect((await app.inject('/api/reminders')).json()).toEqual({ publicKey, enabled: false });
});
