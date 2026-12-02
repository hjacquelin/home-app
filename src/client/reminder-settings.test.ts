// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ReminderControls } from './reminder-settings.tsx';

const publicKey = '-_8';
const endpoint = 'https://fcm.googleapis.com/wp/test';
let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

function installBrowserPush(existingKey?: ArrayBuffer | null) {
  const unsubscribe = vi.fn(async () => true);
  const pushManager = {
    getSubscription: vi.fn(async () => existingKey === undefined ? null : {
      endpoint, options: { applicationServerKey: existingKey }, unsubscribe,
    }),
    subscribe: vi.fn(async (_options: PushSubscriptionOptionsInit) => ({ endpoint })),
  };
  const worker = { pushManager };
  const serviceWorker = {
    register: vi.fn(async () => worker),
    getRegistration: vi.fn(async () => worker),
    ready: Promise.resolve(worker),
  };
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: serviceWorker });
  vi.stubGlobal('PushManager', function PushManager() {});
  const requestPermission = vi.fn<() => Promise<NotificationPermission>>().mockResolvedValue('granted');
  vi.stubGlobal('Notification', { requestPermission });
  return { requestPermission, pushManager, serviceWorker, unsubscribe };
}

function serverSettings(enabled: boolean, key: string | null = publicKey) {
  const calls = vi.fn(async (_url: string, method: string | undefined, _body: BodyInit | null | undefined) => {
    return method ? new Response(null, { status: 204 }) : Response.json({ enabled, publicKey: key });
  });
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => calls(url, init?.method, init?.body));
  return calls;
}

async function show() {
  await act(async () => root.render(createElement(ReminderControls)));
}

function button() {
  return container.querySelector('button')!;
}

test.each([
  { name: 'exact key', key: Uint8Array.of(251, 255).buffer, replace: false },
  { name: 'different last byte', key: Uint8Array.of(251, 254).buffer, replace: true },
  { name: 'shorter key', key: Uint8Array.of(251).buffer, replace: true },
  { name: 'missing key', key: null, replace: true },
  { name: 'no subscription', key: undefined, replace: true },
])('sets up Chrome reminders with $name', async ({ key, replace }) => {
  const browser = installBrowserPush(key);
  const fetch = serverSettings(false);
  await show();
  expect(button().textContent).toBe('Enable reminders');
  await act(async () => button().click());
  expect(browser.requestPermission).toHaveBeenCalledOnce();
  expect(browser.serviceWorker.register).toHaveBeenCalledExactlyOnceWith('/reminder-worker.js');
  expect(browser.pushManager.getSubscription).toHaveBeenCalledOnce();
  if (replace) {
    expect(browser.pushManager.subscribe).toHaveBeenCalledExactlyOnceWith({
      userVisibleOnly: true, applicationServerKey: Uint8Array.of(251, 255),
    });
  } else {
    expect(browser.pushManager.subscribe).not.toHaveBeenCalled();
  }
  expect(browser.unsubscribe).toHaveBeenCalledTimes(key !== undefined && replace ? 1 : 0);
  expect(fetch.mock.calls.slice(1)).toEqual([
    ['/api/reminders', 'PUT', JSON.stringify({ endpoint })],
  ]);
  expect(button().textContent).toBe('Disable reminders');
});

test('permission denial leaves reminders off and allows a later retry', async () => {
  const browser = installBrowserPush();
  browser.requestPermission.mockResolvedValueOnce('denied');
  const fetch = serverSettings(false);
  await show();
  await act(async () => button().click());
  expect(container.querySelector('[role=alert]')?.textContent).toContain('Allow notifications');
  expect(button().textContent).toBe('Enable reminders');
  expect(button().disabled).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(browser.serviceWorker.register).not.toHaveBeenCalled();
  await act(async () => button().click());
  expect(container.querySelector('[role=alert]')).toBeNull();
  expect(button().textContent).toBe('Disable reminders');
});

test('reminders remain off in Home when Chrome cannot remove the subscription', async () => {
  const browser = installBrowserPush(Uint8Array.of(251, 255).buffer);
  browser.unsubscribe.mockRejectedValueOnce(new Error('Chrome unavailable'));
  const fetch = serverSettings(true);
  await show();
  expect(button().textContent).toBe('Disable reminders');
  await act(async () => button().click());
  expect(fetch.mock.calls.slice(1)).toEqual([['/api/reminders', 'DELETE', undefined]]);
  expect(browser.serviceWorker.getRegistration).toHaveBeenCalledOnce();
  expect(browser.unsubscribe).toHaveBeenCalledOnce();
  expect(container.querySelector('[role=alert]')?.textContent).toContain('Reminders are off in Home.');
  expect(button().textContent).toBe('Enable reminders');
});

test('a failed server update leaves the original setting active for retry', async () => {
  const browser = installBrowserPush(Uint8Array.of(251, 255).buffer);
  const fetch = serverSettings(true);
  await show();
  const request = Promise.withResolvers<Response>();
  fetch.mockImplementationOnce(() => request.promise);
  await act(async () => button().click());
  expect(button().disabled).toBe(true);
  await act(async () => request.resolve(new Response(null, { status: 503 })));
  expect(button().disabled).toBe(false);
  expect(button().textContent).toBe('Disable reminders');
  expect(container.querySelector('[role=alert]')?.textContent).toContain('Try again.');
  expect(browser.unsubscribe).not.toHaveBeenCalled();
});

test('existing participants can opt out from a browser without push support', async () => {
  const fetch = serverSettings(true);
  await show();
  await act(async () => button().click());
  expect(fetch.mock.calls.slice(1)).toEqual([['/api/reminders', 'DELETE', undefined]]);
  expect(container.querySelector('button')).toBeNull();
  expect(container.querySelector('[role=alert]')).toBeNull();
});

test('hides enrollment when the server does not supply a public key', async () => {
  const browser = installBrowserPush();
  serverSettings(false, null);
  await show();
  expect(container.querySelector('button')).toBeNull();
  expect(browser.requestPermission).not.toHaveBeenCalled();
});

test('a failed settings request exposes an error without offering enrollment', async () => {
  installBrowserPush();
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 503 })));
  await show();
  expect(container.querySelector('[role=alert]')?.textContent).toContain('load your reminder settings');
  expect(container.querySelector('button')).toBeNull();
});
