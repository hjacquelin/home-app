import { expect } from '@playwright/test';
import { test } from './fixtures.ts';

test('review recent usage, preview what AI sees, and choose a follow-up task', async ({ page, paseo }) => {
  await page.goto('/capture');
  await page.getByRole('textbox').fill('Measure the back gate.');
  await page.getByRole('button', { name: 'Save Capture' }).click();
  await expect(page.getByText('Capture saved.')).toBeVisible();
  const topicUrl = page.url();
  await page.reload();
  await expect(page.getByText('Measure the back gate.')).toBeVisible();
  await page.getByRole('button', { name: 'Add to Topic' }).click();
  await page.getByRole('button', { name: 'Add a reflection' }).click();
  await page.getByRole('textbox').fill('I forgot where I put the tape measure.');
  await page.getByRole('button', { name: 'Save reflection' }).click();
  await expect(page.getByText('Reflection saved.')).toBeVisible();

  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await page.getByRole('link', { name: 'Review usage' }).click();
  await expect(page.getByRole('heading', { name: 'Recent activity' })).toBeVisible();
  await expect(page.getByText('1 deliberate Topic revisit')).toBeVisible();
  await page.getByLabel('What do you remember?').fill('I’m unsure why I put it off.');
  await page.getByRole('checkbox', { name: 'Measure the back gate.' }).check();
  await page.getByRole('button', { name: 'Preview material' }).click();
  const preview = page.getByRole('region', { name: 'Material to send' }).locator('pre');
  await expect(preview).toContainText('Measure the back gate.');
  await expect(preview).not.toContainText('I forgot where I put the tape measure.');
  await expect(page.getByRole('checkbox', { name: 'Include Takeaways' })).not.toBeChecked();
  await page.getByRole('checkbox', { name: 'Include Reflections' }).check();
  await expect(page.getByRole('button', { name: 'Send to AI' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Preview material' }).click();
  await expect(preview).toContainText('I forgot where I put the tape measure.');
  await expect(preview).not.toContainText('I’m unsure why I put it off.');
  expect(paseo.launches).toHaveLength(0);
  const material = await preview.textContent();
  await page.getByRole('button', { name: 'Send to AI' }).click();
  await expect.poll(() => paseo.launches.length).toBe(1);
  const launch = paseo.launches[0];
  expect(launch.context).toBe(material);
  const captureId = JSON.parse(launch.context).captures[0].id;
  paseo.emit(launch.agentId, {
    status: 'turn-ended', agentId: launch.agentId, turnId: 'completed', outcome: 'completed',
    finalMessage: JSON.stringify({
      version: 1, kind: 'usage-review', runId: launch.id,
      themes: 'Small home repairs', friction: 'Finding the right tools may slow things down.',
      tasks: [{ captureId, text: 'Put a tape measure by the gate.' }, { captureId, text: 'Buy a second tape measure.' }],
    }),
  });
  await expect(page.getByText('Small home repairs')).toBeVisible();
  await expect(page.getByText('Finding the right tools may slow things down.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Put a tape measure by the gate.' }).check();
  await page.getByRole('button', { name: 'Create selected tasks' }).click();
  await expect(page.getByText('Task created', { exact: true })).toBeVisible();
  await page.goto(topicUrl);
  await expect(page.getByText('Put a tape measure by the gate.')).toBeVisible();
  await expect(page.getByText('Buy a second tape measure.')).toHaveCount(0);
});
