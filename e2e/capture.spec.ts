import { devices, expect } from '@playwright/test';
import { test } from './fixtures.ts';

test('starts a blank Capture and finds the original fragment after reopening Home', async ({ browser, page }) => {
  await page.goto('/');
  const manifestPath = await page.locator('link[rel=manifest]').getAttribute('href');
  const manifest = await (await page.request.get(manifestPath!)).json();
  expect(manifest).toMatchObject({ display: 'standalone', start_url: '/capture' });

  await page.goto(manifest.start_url);
  const thought = page.getByRole('textbox', { name: 'Your thought' });
  await expect(thought).toHaveValue('');
  const original = '  Hill after the rain?\nlook again  ';
  await thought.fill(original);
  await page.getByRole('button', { name: 'Save Capture' }).click();

  await expect(page.getByRole('status')).toHaveText('Capture saved.');
  await expect(page.getByTestId('original-capture')).toHaveJSProperty('textContent', original);
  await expect(page.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'New Capture' }).click();
  await expect(thought).toHaveValue('');
  const baseURL = new URL(page.url()).origin;
  await page.context().close();

  const reopened = await browser.newContext({ ...devices['Pixel 7'], baseURL });
  try {
    const home = await reopened.newPage();
    await home.goto('/');
    await home.getByRole('link', { name: 'Captures' }).click();
    const preview = home.getByRole('link', { name: /Hill after the rain/ });
    await expect(preview).toHaveJSProperty('textContent', original);
    const revisit = home.waitForResponse(response =>
      response.request().method() === 'POST' && response.url().endsWith('/revisit'));
    await preview.click();
    expect((await revisit).status()).toBe(204);
    await expect(home.getByTestId('original-capture')).toHaveJSProperty('textContent', original);
  } finally {
    await reopened.close();
  }
});

test('keeps the draft through a failed save and a lost response', async ({ page }) => {
  await page.goto('/capture');
  const thought = page.getByRole('textbox', { name: 'Your thought' });
  const original = 'notice where the hall light falls';
  await thought.fill(original);

  await page.route('**/api/captures', route => route.fulfill({ status: 503 }), { times: 1 });
  await page.getByRole('button', { name: 'Save Capture' }).click();
  await expect(page.getByRole('alert')).toContainText('Try again');
  await expect(thought).toHaveValue(original);

  await page.route('**/api/captures', async route => {
    await route.fetch();
    await route.abort('failed');
  }, { times: 1 });
  await page.getByRole('button', { name: 'Save Capture' }).click();
  await expect(page.getByRole('alert')).toContainText('Try again');
  await expect(thought).toHaveValue(original);
  await expect(page.getByText('Capture saved.')).toHaveCount(0);

  await page.getByRole('button', { name: 'Save Capture' }).click();
  await expect(page.getByRole('status')).toHaveText('Capture saved.');
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await page.getByRole('link', { name: 'Captures' }).click();
  await expect(page.getByRole('link', { name: original })).toHaveCount(1);
});
