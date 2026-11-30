import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { test } from './fixtures.ts';

test('renames a Topic and keeps the original wording alongside a related Capture', async ({ page }) => {
  await page.goto('/capture');
  const original = '  Moss by the gate?\nlook after rain  ';
  await page.getByRole('textbox', { name: 'Your thought' }).fill(original);
  await page.getByRole('button', { name: 'Save Capture' }).click();

  await page.getByText('More', { exact: true }).click();
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByRole('textbox', { name: 'Topic name' }).fill('The garden gate');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { name: 'The garden gate' })).toBeVisible();

  await page.getByRole('button', { name: 'Add to Topic' }).click();
  await page.getByRole('button', { name: 'Add a related Capture' }).click();
  await page.getByRole('textbox', { name: 'Your thought' }).fill('The moss is on the north side.');
  await page.getByRole('button', { name: 'Save Capture' }).click();
  await expect(page.getByRole('region', { name: 'Thread' }).getByRole('listitem')).toHaveCount(2);

  const header = page.getByRole('banner');
  await expect(header.getByRole('link', { name: 'New Capture' })).toHaveAttribute('href', '/capture');
  await expect(page.getByRole('link', { name: 'New Capture' })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Home', exact: true })).toHaveCount(1);
  await header.getByRole('link', { name: 'Home', exact: true }).click();
  await page.getByRole('link', { name: 'Captures' }).click();
  await page.getByRole('link', { name: /The garden gate/ }).click();
  const thread = page.getByRole('region', { name: 'Thread' });
  await expect(thread.getByTestId('original-capture')).toHaveJSProperty('textContent', original);
  await expect(thread.getByRole('listitem').nth(1)).toContainText('The moss is on the north side.');
});

test('reopens a Reflection and Takeaway in the Thread without creating follow-up work', async ({ page }) => {
  await page.goto('/capture');
  await page.getByRole('textbox', { name: 'Your thought' }).fill('Look at the garden gate after rain.');
  await page.getByRole('button', { name: 'Save Capture' }).click();

  await page.getByRole('button', { name: 'Add to Topic' }).click();
  await page.getByRole('button', { name: 'Add a reflection' }).click();
  await page.getByRole('textbox', { name: 'Your reflection' }).fill('I only notice the moss when the gate is wet.');
  await page.getByRole('button', { name: 'Save reflection' }).click();
  await expect(page.getByRole('status')).toHaveText('Reflection saved.');

  await page.getByRole('button', { name: 'Add to Topic' }).click();
  await page.getByRole('button', { name: 'Save a takeaway' }).click();
  await page.getByRole('textbox', { name: 'Your takeaway' }).fill('Return in different weather.');
  await page.getByRole('button', { name: 'Save takeaway' }).click();
  await expect(page.getByRole('status')).toHaveText('Takeaway saved.');

  await page.reload();
  const entries = page.getByRole('region', { name: 'Thread' }).getByRole('listitem');
  await expect(entries).toHaveCount(3);
  await expect(entries.nth(0)).toContainText('Look at the garden gate after rain.');
  await expect(entries.nth(1)).toContainText('I only notice the moss when the gate is wet.');
  await expect(entries.nth(2)).toContainText('Return in different weather.');
});

test('gets a resume summary before the timeline and can leave after reading', async ({ page }) => {
  await page.goto('/capture');
  const original = 'See whether plants grow beside the gate.';
  await page.getByRole('textbox', { name: 'Your thought' }).fill(original);
  await page.getByRole('button', { name: 'Save Capture' }).click();
  const leave = () => page.getByRole('link', { name: 'Home', exact: true }).click();
  const reopen = async () => {
    await page.getByRole('link', { name: 'Captures' }).click();
    await page.getByRole('link', { name: original }).click();
  };

  await leave();
  await reopen();
  const summary = page.getByRole('region', { name: 'Resume summary' });
  await expect(summary).toContainText('No additions yet.');
  await page.getByRole('button', { name: 'Add to Topic' }).click();
  await page.getByRole('button', { name: 'Add a reflection' }).click();
  await page.getByRole('textbox', { name: 'Your reflection' }).fill('Only one stem survived the frost.');
  await page.getByRole('button', { name: 'Save reflection' }).click();
  await leave();

  await reopen();
  const regions = page.getByRole('main').getByRole('region');
  await expect(regions.nth(0)).toHaveAccessibleName('Resume summary');
  await expect(regions.nth(1)).toHaveAccessibleName('Thread');
  await expect(summary).toContainText('1 new entry since your last visit.');
  await expect(regions.nth(1)).toContainText('Only one stem survived the frost.');
  await leave();

  await reopen();
  await expect(summary).toContainText('No new entries since your last visit.');
  await expect(regions.nth(1).getByRole('listitem')).toHaveCount(2);
});

test('discovers an Archived Topic and reads its Thread before restoring it', async ({ page }) => {
  const wording = 'Check the gate after rain.';
  await page.goto('/capture');
  await page.getByRole('textbox', { name: 'Your thought' }).fill(wording);
  await page.getByRole('button', { name: 'Save Capture' }).click();
  await expect(page).toHaveURL(/\/topics\//);
  const topicUrl = page.url();
  await page.getByText('More', { exact: true }).click();
  await page.getByRole('button', { name: 'Make Active' }).click();
  await expect(page.getByRole('button', { name: 'Clear Active' })).toBeVisible();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Restore' })).toBeVisible();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await page.getByRole('link', { name: 'Captures' }).click();
  await expect(page.getByText('No Captures yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await page.getByRole('link', { name: 'Archived' }).click();
  await page.getByRole('link', { name: wording }).click();
  await expect(page).toHaveURL(topicUrl);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Thread' })).toContainText(wording);
  await page.getByText('Capture actions', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Think it through with AI' })).toBeDisabled();
  await page.getByText('More', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Rename' })).toBeDisabled();

  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByRole('button', { name: 'Rename' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Make Active' })).toBeEnabled();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await page.getByRole('link', { name: 'Captures' }).click();
  await expect(page.getByRole('link', { name: wording })).toBeVisible();
});


test('requires confirmation to permanently delete an Archived Topic', async ({ page }) => {
  const wording = 'Measure the old gate.';
  await page.goto('/capture');
  await page.getByRole('textbox', { name: 'Your thought' }).fill(wording);
  await page.getByRole('button', { name: 'Save Capture' }).click();
  await expect(page).toHaveURL(/\/topics\//);
  const topicUrl = page.url();
  const remove = page.getByRole('button', { name: 'Delete permanently' });
  await expect(remove).toHaveCount(0);
  await page.getByText('More', { exact: true }).click();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();

  const dismissed = page.waitForEvent('dialog').then(async dialog => {
    const message = dialog.message();
    await dialog.dismiss();
    return message;
  });
  await remove.click({ timeout: 4000 });
  expect(await dismissed).toMatch(/Topic.*Thread.*reports/i);
  await expect(page.getByRole('region', { name: 'Thread' })).toContainText(wording);

  const confirmed = page.waitForEvent('dialog').then(dialog => dialog.accept());
  await remove.click();
  await confirmed;
  await expect(page).toHaveURL(/\/library\/archived$/);
  await expect(page.getByText('No Archived Topics.')).toBeVisible();
  await expect(page.getByRole('link', { name: wording })).toHaveCount(0);
  await page.goto('/library');
  await expect(page.getByText('No Captures yet.')).toBeVisible();

  await page.goto(topicUrl);
  await expect(page.getByRole('alert')).toContainText('Home couldn’t load this Topic.');
  await expect(page.getByText(wording)).toHaveCount(0);
});

test('shows pending Paseo cleanup after permanently deleting a Topic', async ({ page, paseo }) => {
  const topic = await (await page.request.post('/api/captures', {
    data: { text: 'Measure the gate posts', requestId: randomUUID() },
  })).json();
  const url = '/topics/' + topic.id;
  const task = await (await page.request.post('/api' + url + '/tasks', {
    data: { text: 'Compare measurements', owner: 'ai', requestId: randomUUID() },
  })).json();
  expect((await page.request.post('/api' + url + '/tasks/' + task.thread.at(-1).id + '/runs')).status()).toBe(202);
  const { id, agentId } = paseo.launches[0];
  paseo.emit(agentId, {
    status: 'turn-ended', agentId, turnId: 'done', outcome: 'completed',
    finalMessage: JSON.stringify({ version: 1, runId: id, kind: 'report', reportMarkdown: 'The posts are 90 cm apart.' }),
  });
  const archiveWorkspace = paseo.archiveWorkspace.bind(paseo);
  paseo.archiveWorkspace = async () => { throw new Error('Paseo is offline'); };
  await page.goto(url);
  await page.getByText('More', { exact: true }).click();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Delete permanently' }).click();

  await expect(page).toHaveURL(/\/library\/archived$/);
  await expect(page.getByRole('status').filter({ hasText: 'Paseo cleanup pending' }))
    .toHaveText('Paseo cleanup pending for 1 workspace.');
  expect((await page.request.get('/api' + url)).status()).toBe(404);
  paseo.archiveWorkspace = archiveWorkspace;
  await expect(page.getByText('Paseo cleanup pending', { exact: false })).toHaveCount(0, { timeout: 7_000 });
});
