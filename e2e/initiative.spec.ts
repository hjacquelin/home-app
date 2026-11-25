import { expect } from '@playwright/test';
import { test } from './fixtures.ts';

test('reopens the source and Initiative in both directions and gates drafting on Spec approval', async ({ page }) => {
  await page.goto('/capture');
  await page.getByRole('textbox', { name: 'Your thought' }).fill('The gate hinge sticks after rain.');
  await page.getByRole('button', { name: 'Save Capture' }).click();
  await page.getByRole('button', { name: 'Add a reflection' }).click();
  await page.getByRole('textbox', { name: 'Your reflection' }).fill('It sticks only when the wood swells.');
  await page.getByRole('button', { name: 'Save reflection' }).click();
  await page.getByRole('button', { name: 'Save a takeaway' }).click();
  await page.getByRole('textbox', { name: 'Your takeaway' }).fill('Leave room for wet weather.');
  await page.getByRole('button', { name: 'Save takeaway' }).click();

  await page.getByRole('button', { name: 'Start an Initiative' }).click();
  await page.getByRole('textbox', { name: 'Initiative name' }).fill('Repair the gate');
  await page.getByRole('textbox', { name: 'Initiative summary' }).fill('Replace the hinge and leave room for rain.');
  await page.getByRole('button', { name: 'Start Initiative' }).click();
  await expect(page.getByRole('heading', { name: 'Repair the gate' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Draft implementation tickets' })).toHaveCount(0);
  const approveBeforeLink = await page.request.post('/api' + new URL(page.url()).pathname + '/spec/approve');
  expect(approveBeforeLink.status()).toBe(409);
  const thread = page.getByRole('region', { name: 'Thread' });
  await thread.getByRole('link', { name: 'Source Capture' }).click();
  await expect(thread).toContainText('It sticks only when the wood swells.');
  await expect(thread).toContainText('Leave room for wet weather.');
  await expect(page.getByRole('button', { name: 'Start an Initiative' })).toBeDisabled();
  await thread.getByRole('link', { name: 'Repair the gate' }).click();

  await page.getByRole('button', { name: 'Add a task' }).click();
  await page.getByRole('textbox', { name: 'Task description' }).fill('Measure the hinge.');
  await page.getByRole('button', { name: 'Save task' }).click();
  await expect(thread).toContainText('Measure the hinge.');
  await page.getByRole('button', { name: 'Link a Spec' }).click();
  await page.getByRole('textbox', { name: 'Spec reference' }).fill('https://example.com/gate-spec');
  await page.getByRole('button', { name: 'Link Spec' }).click();
  await expect(thread.getByRole('link', { name: 'Open Spec' })).toHaveAttribute('href', 'https://example.com/gate-spec');
  await expect(page.getByRole('button', { name: 'Draft implementation tickets' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve Spec' }).click();
  await expect(page.getByRole('button', { name: 'Draft implementation tickets' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Draft implementation tickets' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve Spec' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Make Active' }).click();
  await expect(page.getByRole('button', { name: 'Clear Active' })).toBeVisible();

  await page.getByRole('link', { name: 'Home', exact: true }).click();
  const active = page.getByRole('region', { name: 'Active Topic' });
  await expect(active.getByRole('link', { name: 'Repair the gate' })).toBeVisible();
  await expect(active.getByRole('link', { name: /Measure the hinge/ })).toBeVisible();
  await page.getByRole('link', { name: 'Initiatives' }).click();
  await expect(page.getByRole('link', { name: /Repair the gate/ })).toContainText('Replace the hinge and leave room for rain.');
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await page.getByRole('link', { name: 'Captures' }).click();
  await expect(page.getByRole('link', { name: 'The gate hinge sticks after rain.' })).toBeVisible();
});
