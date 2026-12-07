import { writeFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { test as appTest } from './fixtures.ts';

// Focused diagnostics for the notification flow, scoped to this file so other
// specs pay no trace overhead. retain-on-failure keeps the trace of the first
// failing attempt even under the default no-retries config, and when a test
// fails the fixture records the browser version and the effective notification
// permission for the tested app origin as a JSON artifact.
const test = appTest.extend<{ notificationDiagnostics: void }>({
  notificationDiagnostics: [async ({ browser, page, baseURL }, use, testInfo) => {
    await use();
    if (testInfo.status === testInfo.expectedStatus) return;
    const errors: string[] = [];
    let browserVersion: string | null = null;
    let notificationPermission: string | null = null;
    try {
      browserVersion = await browser.version();
    } catch (error) {
      errors.push(`browser version: ${String(error)}`);
    }
    try {
      const origin = baseURL ? new URL(baseURL).origin : null;
      if (origin) {
        // Read the permission from the app origin itself, navigating there if
        // the test failed before reaching it.
        if (new URL(page.url()).origin !== origin) await page.goto(origin, { timeout: 5_000 });
        notificationPermission = await page.evaluate(() => Notification.permission);
      }
    } catch (error) {
      errors.push(`notification permission: ${String(error)}`);
    }
    // Write the file before attaching so the artifact exists on disk even with
    // reporters that do not materialize body attachments.
    const file = testInfo.outputPath('notification-diagnostics.json');
    writeFileSync(file, JSON.stringify({ browserVersion, notificationPermission, errors }, null, 2));
    await testInfo.attach('notification-diagnostics', { path: file, contentType: 'application/json' });
  }, { auto: true }],
});

test.use({ trace: 'retain-on-failure' });

test('enables reminders after Chrome grants permission and can opt out', async ({ context, page }) => {
  const endpoint = 'https://fcm.googleapis.com/wp/pixel';
  const publicKey = 'AQID';
  let saved: string | null = null;
  await page.route('**/api/reminders', async route => {
    const request = route.request();
    if (request.method() === 'GET') {
      await route.fulfill({ json: { publicKey, enabled: saved !== null } });
    } else {
      saved = request.method() === 'PUT' ? request.postDataJSON().endpoint : null;
      await route.fulfill({ status: 204 });
    }
  });

  // Exercise the real service worker registration while replacing the browser's
  // push service, which needs a network connection and a device subscription.
  await page.addInitScript(subscriptionEndpoint => {
    let subscription: PushSubscription | null = null;
    PushManager.prototype.getSubscription = async () => subscription;
    PushManager.prototype.subscribe = async options => {
      if (!options?.userVisibleOnly || !options.applicationServerKey) throw new Error('Missing push options');
      subscription = {
        endpoint: subscriptionEndpoint,
        unsubscribe: async () => { subscription = null; return true; },
      } as PushSubscription;
      return subscription;
    };
    Notification.requestPermission = async () => Notification.permission;
  }, endpoint);

  await page.goto('/');
  const enable = page.getByRole('button', { name: 'Enable reminders' });
  await enable.click();
  await expect(page.getByRole('alert')).toHaveText('Allow notifications for Home in Chrome to enable reminders.');
  expect(saved).toBeNull();

  await context.grantPermissions(['notifications']);
  await enable.click();
  const disable = page.getByRole('button', { name: 'Disable reminders' });
  await expect(disable).toBeVisible();
  expect(saved).toBe(endpoint);
  await page.reload();
  await disable.click();
  await expect(enable).toBeVisible();
  expect(saved).toBeNull();
});

for (const { name, key, savedEndpoint } of [
  { name: 'reuses a matching key', key: [1, 2, 3], savedEndpoint: 'https://push.example/existing' },
  { name: 'replaces a different key of the same length', key: [1, 2, 4], savedEndpoint: 'https://push.example/replacement' },
]) {
  test(name, async ({ context, page }) => {
    await context.grantPermissions(['notifications']);
    await page.route('**/api/reminders', async route => {
      if (route.request().method() === 'GET') {
        await route.fulfill({ json: { publicKey: 'AQID', enabled: false } });
      } else {
        await route.fulfill({ status: 204 });
      }
    });
    await page.addInitScript(existingKey => {
      let subscribed = true;
      const existing = {
        endpoint: 'https://push.example/existing',
        options: { applicationServerKey: Uint8Array.from(existingKey).buffer },
        unsubscribe: async () => { subscribed = false; return true; },
      } as PushSubscription;
      PushManager.prototype.getSubscription = async () => subscribed ? existing : null;
      PushManager.prototype.subscribe = async () => {
        if (subscribed) throw new Error('Existing subscription must be removed first');
        return { endpoint: 'https://push.example/replacement' } as PushSubscription;
      };
      Notification.requestPermission = async () => Notification.permission;
    }, key);

    await page.goto('/');
    const saved = page.waitForRequest(request => request.url().endsWith('/api/reminders') && request.method() === 'PUT');
    await page.getByRole('button', { name: 'Enable reminders' }).click();
    expect((await saved).postDataJSON()).toEqual({ endpoint: savedEndpoint });
    await expect(page.getByRole('button', { name: 'Disable reminders' })).toBeVisible();
  });
}
