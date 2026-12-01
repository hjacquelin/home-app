import { afterEach, expect, test, vi } from 'vitest';
import { setReminderSubscription } from './api.ts';

afterEach(() => vi.unstubAllGlobals());

test('opts in with the Chrome endpoint and opts out without a request body', async () => {
  const endpoint = 'https://fcm.googleapis.com/wp/pixel';
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);

  await expect(setReminderSubscription(endpoint)).resolves.toBeUndefined();
  await expect(setReminderSubscription(null)).resolves.toBeUndefined();
  expect(fetch.mock.calls).toEqual([
    ['/api/reminders', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint }) }],
    ['/api/reminders', { method: 'DELETE' }],
  ]);
});

test.each([
  ['{"message":"A Chrome push subscription is required."}', 'A Chrome push subscription is required.'],
  ['temporarily unavailable', 'Home request failed (400)'],
  ['{"message":42}', 'Home request failed (400)'],
])('reports the server error when changing reminder settings (%#)', async (body, message) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 400 })));
  await expect(setReminderSubscription('https://fcm.googleapis.com/wp/pixel')).rejects.toThrow(message);
});
