import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { test } from './fixtures.ts';

test('starts thinking from a Topic and approves a proposed AI task without running it', async ({ page, paseo }) => {
  const saved = await page.request.post('/api/captures', {
    data: { text: 'The back gate needs a new hinge.', requestId: randomUUID() },
  });
  const related = await page.request.post('/api/captures', {
    data: { text: 'The outside hardware is brass.', requestId: randomUUID() },
  });
  const { id } = await saved.json();
  await page.request.post('/api/topics/' + id + '/captures', { data: { text: 'The latch sticks.', requestId: randomUUID() } });
  await page.request.post('/api/topics/' + id + '/notes', { data: { kind: 'reflection', text: 'Rain makes it worse.', requestId: randomUUID() } });
  await page.goto('/topics/' + id);
  async function openThink() {
    await page.getByRole('button', { name: 'Add to Topic' }).click();
    await page.getByRole('button', { name: 'Think it through with AI' }).click();
  }
  await expect(page.getByRole('button', { name: 'Add to Topic' })).toBeVisible();
  await expect(page.getByText('Capture actions', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add to Topic' }).click();
  for (const name of ['Think it through with AI', 'Start an Initiative', 'Explore with Wayfinder']) {
    await expect(page.getByRole('button', { name })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Cancel' }).click();
  await openThink();
  await expect(paseo.launches).toHaveLength(0);
  await page.getByLabel('The outside hardware is brass.').check();
  await page.getByRole('button', { name: 'Start thinking with AI' }).click();
  await expect.poll(() => paseo.launches.length).toBe(1);
  const { id: runId, agentId } = paseo.launches[0];
  expect(paseo.launches[0].context).toContain((await related.json()).id);
  expect(paseo.launches[0].context).toContain('The back gate needs a new hinge.');
  expect(paseo.launches[0].context).toContain('The latch sticks.');
  expect(paseo.launches[0].context).toContain('Rain makes it worse.');
  expect(JSON.parse(paseo.launches[0].context).sourceCaptureId).toBeNull();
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
  await expect(thinking.getByRole('link', { name: 'Open in Paseo', exact: true })).toBeVisible();
  await expect(thinking.getByRole('button', { name: 'Approve task' })).toHaveCount(0);
  await expect(thread.getByRole('link', { name: 'Source Capture' })).toHaveCount(0);
  await expect(thread.getByRole('button', { name: 'Run with AI' })).toBeVisible();
  expect(paseo.launches).toHaveLength(1);
  await openThink();
  await page.getByRole('button', { name: 'Start thinking with AI' }).click();
  await expect.poll(() => paseo.launches.length).toBe(2);
  const planRun = paseo.launches[1];
  paseo.emit(planRun.agentId, {
    status: 'turn-ended', agentId: planRun.agentId, turnId: 'plan', outcome: 'completed',
    finalMessage: JSON.stringify({ version: 1, runId: planRun.id, kind: 'plan', text: 'Measure before replacing.' }),
  });
  await thinking.getByRole('button', { name: 'Approve plan' }).click();
  await expect(thread.getByText('Measure before replacing.')).toBeVisible();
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
    await page.getByRole('button', { name: 'Add to Topic' }).click();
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


test('starts from an Initiative Topic without Captures and blocks Archived Topics', async ({ page, paseo }) => {
  const source = await (await page.request.post('/api/captures', { data: { text: 'Gate work', requestId: randomUUID() } })).json();
  const initiative = await (await page.request.post('/api/topics/' + source.id + '/initiative', {
    data: { title: 'Repair gate', summary: 'A separate project', specReference: '' },
  })).json();
  await page.goto('/topics/' + initiative.id);
  await page.getByRole('button', { name: 'Add to Topic' }).click();
  await page.getByRole('button', { name: 'Think it through with AI' }).click();
  await page.getByRole('button', { name: 'Start thinking with AI' }).click();
  await expect.poll(() => paseo.launches.length).toBe(1);
  expect(JSON.parse(paseo.launches[0].context).sourceCaptureId).toBeNull();
  await page.reload();
  await expect(page.getByRole('region', { name: 'AI thinking' }).getByRole('link', { name: 'Open in Paseo' })).toBeVisible();
  await page.request.post('/api/topics/' + initiative.id + '/archive');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Think it through with AI' })).toHaveCount(0);
  expect((await page.request.post('/api/topics/' + initiative.id + '/thinking', { data: { requestId: randomUUID() } })).status()).toBe(409);
});
