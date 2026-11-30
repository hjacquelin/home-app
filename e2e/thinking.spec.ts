import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { test } from './fixtures.ts';

test('starts thinking from a Capture and approves a proposed AI task without running it', async ({ page, paseo }) => {
  const saved = await page.request.post('/api/captures', {
    data: { text: 'The back gate needs a new hinge.', requestId: randomUUID() },
  });
  const related = await page.request.post('/api/captures', {
    data: { text: 'The outside hardware is brass.', requestId: randomUUID() },
  });
  const { id } = await saved.json();
  await page.goto('/topics/' + id);
  const captureActions = page.getByText('Capture actions', { exact: true });
  const think = page.getByRole('button', { name: 'Think it through with AI' });
  await expect(think).toBeHidden();
  await captureActions.click();
  await think.click();
  await expect(paseo.launches).toHaveLength(0);
  await page.getByLabel('The outside hardware is brass.').check();
  await page.getByRole('button', { name: 'Start thinking with AI' }).click();
  await expect.poll(() => paseo.launches.length).toBe(1);
  const { id: runId, agentId } = paseo.launches[0];
  expect(paseo.launches[0].context).toContain((await related.json()).id);
  paseo.emit(agentId, {
    status: 'turn-ended', agentId, turnId: 'proposal', outcome: 'completed',
    finalMessage: JSON.stringify({ version: 1, runId, kind: 'task', text: 'Compare brass hinges.', owner: 'ai' }),
  });

  const thinking = page.getByRole('region', { name: 'AI thinking' });
  const thread = page.getByRole('region', { name: 'Thread' });
  await expect(thinking.getByText('Compare brass hinges.')).toBeVisible();
  await expect(thread.getByText('Compare brass hinges.')).toHaveCount(0);
  await thinking.getByRole('button', { name: 'Approve task' }).click();
  await expect(thread.getByText('Compare brass hinges.')).toBeVisible();
  await expect(thread.getByRole('link', { name: 'Source Capture' })).toHaveAttribute('href', /^#capture-/);
  await expect(thread.getByRole('button', { name: 'Run with AI' })).toBeVisible();
  expect(paseo.launches).toHaveLength(1);
});

test('hides Archived Topics from new context choices and explains a stale selection', async ({ page, paseo }) => {
  const save = async (text: string) => (await page.request.post('/api/captures', {
    data: { text, requestId: randomUUID() },
  })).json();
  const current = await save('Repair the garden gate.');
  const context = await save('Use the brass hinge.');
  await save('Measure the gate opening.');
  const contextUrl = '/api/topics/' + context.id;

  await page.goto('/topics/' + current.id);
  async function openPicker() {
    await page.getByText('Capture actions', { exact: true }).click();
    await page.getByRole('button', { name: 'Think it through with AI' }).click();
  }
  const contextChoice = page.getByRole('checkbox', { name: 'Use the brass hinge.' });
  await openPicker();
  await contextChoice.check();
  expect((await page.request.post(contextUrl + '/archive')).ok()).toBe(true);
  await page.getByRole('button', { name: 'Start thinking with AI' }).click();
  await expect(page.getByRole('alert')).toHaveText('Restore the included Topics before using them as AI context.');
  expect(paseo.launches).toHaveLength(0);

  await page.getByRole('button', { name: 'Cancel' }).click();
  await openPicker();
  await expect(page.getByRole('checkbox', { name: 'Measure the gate opening.' })).toBeVisible();
  await expect(contextChoice).toHaveCount(0);

  expect((await page.request.post(contextUrl + '/restore')).ok()).toBe(true);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await openPicker();
  await contextChoice.check();
  await page.getByRole('button', { name: 'Start thinking with AI' }).click();
  await expect.poll(() => paseo.launches.length).toBe(1);
  expect(paseo.launches[0].context).toContain(context.id);
});
