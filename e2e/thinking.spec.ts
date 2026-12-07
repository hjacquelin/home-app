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

  const thread = page.getByRole('region', { name: 'Thread' });
  const runs = thread.locator('li.thinking-run');
  await expect(runs.first()).toContainText('Compare brass hinges.');
  await expect(runs.first().getByRole('button', { name: 'Approve task' })).toBeVisible();
  await runs.first().getByRole('button', { name: 'Approve task' }).click();
  // The full report stays in place inside its thinking run entry, and the approval
  // control is replaced by a link to the separate Task entry in the Thread.
  await expect(runs.first()).toContainText('Compare brass hinges.');
  await expect(runs.first().getByRole('button', { name: 'Approve task' })).toHaveCount(0);
  const taskLink = runs.first().getByRole('link', { name: 'View approved task' });
  await expect(taskLink).toBeVisible();
  const taskEntry = thread.locator('li.task', { hasText: 'Compare brass hinges.' });
  await expect(taskEntry).toBeVisible();
  await expect(thread.getByRole('link', { name: 'Open in Paseo', exact: true })).toBeVisible();
  await expect(thread.getByRole('link', { name: 'Source Capture' })).toHaveCount(0);
  await expect(taskEntry.getByRole('button', { name: 'Run with AI' })).toBeVisible();
  // Approving alone launches no run; the AI-owned Task runs only when the user starts it.
  expect(paseo.launches).toHaveLength(1);

  // The link follows to the Task entry and still works after reload.
  await taskLink.click();
  await expect(page).toHaveURL(/#task-/);
  await page.reload();
  await expect(runs.first()).toContainText('Compare brass hinges.');
  await expect(taskLink).toBeVisible();
  await taskLink.click();
  await expect(taskEntry).toBeVisible();
  await openThink();
  await page.getByRole('button', { name: 'Start thinking with AI' }).click();
  await expect.poll(() => paseo.launches.length).toBe(2);
  const planRun = paseo.launches[1];
  paseo.emit(planRun.agentId, {
    status: 'turn-ended', agentId: planRun.agentId, turnId: 'plan', outcome: 'completed',
    finalMessage: JSON.stringify({ version: 1, runId: planRun.id, kind: 'plan', text: 'Measure before replacing.' }),
  });
  await expect(runs.nth(1)).toContainText('Measure before replacing.');
  await runs.nth(1).getByRole('button', { name: 'Approve plan' }).click();
  // The full plan proposal stays in place, with a link to the separate plan entry.
  await expect(runs.nth(1)).toContainText('Measure before replacing.');
  await expect(runs.nth(1).getByRole('button', { name: 'Approve plan' })).toHaveCount(0);
  const planLink = runs.nth(1).getByRole('link', { name: 'View approved plan' });
  await expect(planLink).toBeVisible();
  await expect(planLink).toHaveAttribute('href', /^#plan-/);
  const planEntry = thread.locator('li.plan', { hasText: 'Measure before replacing.' });
  await expect(planEntry).toBeVisible();
  // Approving alone launched nothing beyond the two thinking runs.
  expect(paseo.launches).toHaveLength(2);

  await planLink.click();
  await expect(page).toHaveURL(/#plan-/);
  await page.reload();
  await expect(runs.nth(1)).toContainText('Measure before replacing.');
  await expect(planLink).toBeVisible();
  await planLink.click();
  await expect(planEntry).toBeVisible();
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
  await expect(page.getByRole('region', { name: 'Thread' }).getByRole('link', { name: 'Open in Paseo' })).toBeVisible();
  await page.request.post('/api/topics/' + initiative.id + '/archive');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Think it through with AI' })).toHaveCount(0);
  expect((await page.request.post('/api/topics/' + initiative.id + '/thinking', { data: { requestId: randomUUID() } })).status()).toBe(409);
});

test('later thinking runs carry completed reports as prior AI output with approval state', async ({ page, paseo }) => {
  const save = async (text: string) => (await page.request.post('/api/captures', {
    data: { text, requestId: randomUUID() },
  })).json() as Promise<{ id: string }>;
  const named = async (text: string, title: string) => {
    const created = await save(text);
    await page.request.patch('/api/topics/' + created.id, { data: { title } });
    return { ...created, title };
  };
  const main = await named('Repair the garden gate.', 'Garden gate');
  const selected = await named('Use the brass hinge.', 'Brass hinge');
  const unrelated = await save('An unrelated Capture.');

  async function openThink() {
    await page.getByRole('button', { name: 'Add to Topic' }).click();
    await page.getByRole('button', { name: 'Think it through with AI' }).click();
  }
  async function startThinking() {
    await page.getByRole('button', { name: 'Start thinking with AI' }).click();
    await expect.poll(() => paseo.launches.length).toBeGreaterThanOrEqual(1);
  }
  const priorReports = (launchIndex: number) =>
    JSON.parse(paseo.launches[launchIndex].context).priorReports as {
      topicId: string; topicTitle: string | null; owner: string; kind: string; text: string; proposal: string | null;
    }[];

  // Give the selected and unselected Topics completed reports of their own.
  await page.goto('/topics/' + selected.id);
  await openThink();
  await startThinking();
  const selectedRun = paseo.launches[0];
  paseo.emit(selectedRun.agentId, {
    status: 'turn-ended', agentId: selectedRun.agentId, turnId: 'plan', outcome: 'completed',
    finalMessage: JSON.stringify({ version: 1, runId: selectedRun.id, kind: 'plan', text: 'Measure before replacing.' }),
  });
  await page.goto('/topics/' + unrelated.id);
  await openThink();
  await startThinking();
  const unrelatedRun = paseo.launches[1];
  paseo.emit(unrelatedRun.agentId, {
    status: 'turn-ended', agentId: unrelatedRun.agentId, turnId: 'plan', outcome: 'completed',
    finalMessage: JSON.stringify({ version: 1, runId: unrelatedRun.id, kind: 'plan', text: 'Unrelated report.' }),
  });

  // The launching Topic completes a task proposal that is still pending.
  await page.goto('/topics/' + main.id);
  await openThink();
  await startThinking();
  const mainRun = paseo.launches[2];
  paseo.emit(mainRun.agentId, {
    status: 'turn-ended', agentId: mainRun.agentId, turnId: 'task', outcome: 'completed',
    finalMessage: JSON.stringify({ version: 1, runId: mainRun.id, kind: 'task', text: 'Compare brass hinges.', owner: 'ai' }),
  });

  // Before approval, the next launch carries the pending proposal as prior AI output.
  await openThink();
  await startThinking();
  await expect.poll(() => paseo.launches.length).toBe(4);
  expect(priorReports(3)).toEqual([
    { topicId: main.id, topicTitle: 'Garden gate', owner: 'ai', kind: 'task', text: 'Compare brass hinges.', proposal: 'pending' },
  ]);

  await page.getByRole('button', { name: 'Approve task' }).click();
  // After approval, the report state changes and an additional selected Topic joins.
  await openThink();
  await page.getByRole('checkbox', { name: 'Use the brass hinge.' }).check();
  await startThinking();
  await expect.poll(() => paseo.launches.length).toBe(5);
  expect(priorReports(4)).toEqual([
    { topicId: main.id, topicTitle: 'Garden gate', owner: 'ai', kind: 'task', text: 'Compare brass hinges.', proposal: 'approved' },
    { topicId: selected.id, topicTitle: 'Brass hinge', owner: 'ai', kind: 'plan', text: 'Measure before replacing.', proposal: 'pending' },
  ]);
  expect(paseo.launches[4].context).not.toContain('Unrelated report.');
});

test('records AI thinking runs in the Thread in start order, once each after reload', async ({ page, paseo }) => {
  const { id } = await (await page.request.post('/api/captures', {
    data: { text: 'The hallway feels cramped.', requestId: randomUUID() },
  })).json();
  await page.goto('/topics/' + id);
  const thread = page.getByRole('region', { name: 'Thread' });
  const runs = thread.locator('li.thinking-run');
  async function openThink() {
    await page.getByRole('button', { name: 'Add to Topic' }).click();
    await page.getByRole('button', { name: 'Think it through with AI' }).click();
  }

  await openThink();
  await page.getByRole('button', { name: 'Start thinking with AI' }).click();
  await expect.poll(() => paseo.launches.length).toBe(1);
  const runA = paseo.launches[0];
  await expect(runs).toHaveCount(1);
  await expect(runs.first()).toContainText('AI thinking');
  await expect(runs.first().getByRole('status')).toHaveText('Working in Paseo');

  await page.getByRole('button', { name: 'Add to Topic' }).click();
  await page.getByRole('button', { name: 'Add a reflection' }).click();
  await page.getByRole('textbox', { name: 'Your reflection' }).fill('It is darker near the window.');
  await page.getByRole('button', { name: 'Save reflection' }).click();
  await expect(thread.getByText('It is darker near the window.')).toBeVisible();

  await openThink();
  await page.getByRole('button', { name: 'Start thinking with AI' }).click();
  await expect.poll(() => paseo.launches.length).toBe(2);
  const runB = paseo.launches[1];
  paseo.emit(runB.agentId, {
    status: 'turn-ended', agentId: runB.agentId, turnId: 'plan', outcome: 'completed',
    finalMessage: JSON.stringify({ version: 1, runId: runB.id, kind: 'plan', text: 'Add a lamp near the window.' }),
  });
  paseo.emit(runA.agentId, {
    status: 'turn-ended', agentId: runA.agentId, turnId: 'question', outcome: 'completed',
    finalMessage: JSON.stringify({ version: 1, runId: runA.id, kind: 'question', text: 'What would you like to change about the hallway?' }),
  });
  await expect(runs).toHaveCount(2);
  await expect(runs.nth(0)).toContainText('What would you like to change about the hallway?');
  await expect(runs.nth(1)).toContainText('Add a lamp near the window.');

  await openThink();
  await page.getByRole('button', { name: 'Start thinking with AI' }).click();
  await expect.poll(() => paseo.launches.length).toBe(3);
  const runC = paseo.launches[2];
  paseo.emit(runC.agentId, {
    status: 'turn-ended', agentId: runC.agentId, turnId: 'crash', outcome: 'failed', finalMessage: null,
  });
  await expect(runs).toHaveCount(3);
  await expect(runs.nth(2).getByRole('status')).toHaveText('AI run unfinished');

  await page.reload();
  await expect(runs).toHaveCount(3);
  await expect(runs.nth(0)).toContainText('What would you like to change about the hallway?');
  await expect(runs.nth(1)).toContainText('Add a lamp near the window.');
  await expect(runs.nth(2).getByRole('status')).toHaveText('AI run unfinished');
  await expect(thread.getByText('It is darker near the window.')).toBeVisible();
});
