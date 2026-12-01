import { generateVAPIDKeys } from 'web-push';
import { afterEach, expect, test, vi } from 'vitest';
import { configureWebPush } from './web-push.ts';

const keys = generateVAPIDKeys();
const env = {
  HOME_VAPID_SUBJECT: 'mailto:home@example.test',
  HOME_VAPID_PUBLIC_KEY: keys.publicKey,
  HOME_VAPID_PRIVATE_KEY: keys.privateKey,
};
const endpoint = 'https://fcm.googleapis.com/fcm/send/subscription';

afterEach(() => vi.unstubAllGlobals());

test('requires a valid VAPID configuration before enabling Web Push', () => {
  expect(configureWebPush({})).toBeUndefined();
  expect(() => configureWebPush({ HOME_VAPID_PUBLIC_KEY: keys.publicKey })).toThrow(/together/);
  expect(() => configureWebPush({ ...env, HOME_VAPID_PRIVATE_KEY: 'invalid' })).toThrow(/key pair/);
  expect(configureWebPush(env)?.publicKey).toBe(keys.publicKey);
});

test.each([
  [201, undefined],
  [404, { kind: 'expired' }],
  [410, { kind: 'expired' }],
  [429, { kind: 'retry', after: '360' }],
  [503, { kind: 'retry', after: '360' }],
] as const)('maps push response %s to its delivery result', async (status, result) => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(null, {
    status, headers: { 'Retry-After': '360' },
  }));
  vi.stubGlobal('fetch', fetch);

  await expect(configureWebPush(env)!.send(endpoint, 300)).resolves.toEqual(result);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(endpoint, expect.objectContaining({
    method: 'POST', redirect: 'error',
    headers: expect.objectContaining({
      Authorization: expect.stringMatching(/^vapid /i), TTL: '300', Urgency: 'high',
    }),
  }));
});

test('rejects a response with an uncertain delivery outcome', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 500 })));
  await expect(configureWebPush(env)!.send(endpoint, 300)).rejects.toThrow('HTTP 500');
});

const dnsFailure = Object.assign(new Error('DNS failed'), { code: 'ENOTFOUND' });
const connectionReset = Object.assign(new Error('Connection reset'), { code: 'ECONNRESET' });

test.each([
  [dnsFailure, true],
  [new AggregateError([dnsFailure, dnsFailure]), true],
  [new AggregateError([dnsFailure, connectionReset]), false],
  [new AggregateError([]), false],
  [connectionReset, false],
  [undefined, false],
  [{ code: 'ENOTFOUND' }, false],
  [Object.assign(new Error('Unexpected error code'), { code: 4 }), false],
])('retries only when the connection definitely failed before delivery (%#)', async (cause, retryable) => {
  const error = new TypeError('fetch failed', { cause });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(error));
  const delivery = configureWebPush(env)!.send(endpoint, 300);
  if (retryable) await expect(delivery).resolves.toEqual({ kind: 'retry' });
  else await expect(delivery).rejects.toBe(error);
});
