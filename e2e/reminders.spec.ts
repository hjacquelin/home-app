import { expect } from '@playwright/test';
import { test } from './fixtures.ts';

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
