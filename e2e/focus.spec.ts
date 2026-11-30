import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';
import { test } from './fixtures.ts';

async function saveCapture(request: APIRequestContext, text: string, title: string) {
  const saved = await request.post('/api/captures', { data: { text, requestId: randomUUID() } });
  expect(saved.ok()).toBe(true);
  const { id } = await saved.json();
  const url = '/topics/' + id;
  const named = await request.patch('/api' + url, { data: { title } });
  expect(named.ok()).toBe(true);
  return url;
}

test('chooses one Active Topic from its Thread, reopens it from Home, switches and clears it', async ({ page }) => {
  const gate = await saveCapture(page.request, 'Check how the gate fits after rain.', 'Garden gate');
  const path = await saveCapture(page.request, 'Look at the puddle by the steps.', 'Garden path');
  const active = page.getByRole('region', { name: 'Active Topic' });
  const home = () => page.getByRole('link', { name: 'Home', exact: true }).click();

  await page.goto(gate);
  await page.getByText('More', { exact: true }).click();
  await page.getByRole('button', { name: 'Make Active' }).click();
  await expect(page.getByRole('button', { name: 'Clear Active' })).toBeVisible();
  await home();
  await page.reload();
  await expect(active.getByRole('heading')).toHaveText('Garden gate');
  await active.getByRole('link', { name: 'Open Topic' }).click();
  await expect(page.getByRole('region', { name: 'Thread' })).toContainText('Check how the gate fits after rain.');

  await page.goto(path);
  await page.getByText('More', { exact: true }).click();
  await page.getByRole('button', { name: 'Make Active' }).click();
  await expect(page.getByRole('button', { name: 'Clear Active' })).toBeVisible();
  await home();
  await expect(active.getByRole('heading')).toHaveText('Garden path');

  await active.getByRole('link', { name: 'Open Topic' }).click();
  await page.getByText('More', { exact: true }).click();
  await page.getByRole('button', { name: 'Clear Active' }).click();
  await expect(page.getByRole('button', { name: 'Make Active' })).toBeVisible();
  await home();
  await page.reload();
  await expect(active).toContainText('No Active Topic.');
  await expect(active.getByRole('link')).toHaveCount(0);
});

test('opens the Active Topic’s first open task and groups other unfinished work by Topic', async ({ page }) => {
  const gate = await saveCapture(page.request, 'Check how the gate fits after rain.', 'Garden gate');
  const path = await saveCapture(page.request, 'Look at the puddle by the steps.', 'Garden path');
  const addTask = async (topic: string, text: string, owner: 'user' | 'ai' = 'user') => {
    const saved = await page.request.post('/api' + topic + '/tasks', {
      data: { text, owner, requestId: randomUUID() },
    });
    expect(saved.ok()).toBe(true);
    const { thread } = await saved.json();
    return thread.find((entry: { text: string }) => entry.text === text).id;
  };
  const completed = await addTask(gate, 'Measure the hinge');
  await addTask(gate, 'Find a replacement hinge', 'ai');
  await addTask(gate, 'Oil the latch');
  await addTask(path, 'Level the stones');
  await addTask(path, 'Fill the gaps');
  expect((await page.request.post('/api' + gate + '/tasks/' + completed + '/complete')).ok()).toBe(true);

  await page.goto(gate);
  await page.getByText('More', { exact: true }).click();
  await page.getByRole('button', { name: 'Make Active' }).click();
  await expect(page.getByRole('button', { name: 'Clear Active' })).toBeVisible();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  const active = page.getByRole('region', { name: 'Active Topic' });
  await expect(active.getByRole('link', { name: /Find a replacement hinge/ })).toBeVisible();
  const unfinished = page.getByText('Other unfinished work', { exact: true });
  await expect(page.getByRole('link', { name: 'Level the stones', exact: true })).toBeHidden();
  await unfinished.click();
  const pathGroup = page.getByRole('region', { name: 'Garden path' });
  await expect(pathGroup.getByRole('link')).toHaveText(['Garden path', 'Level the stones', 'Fill the gaps']);
  const gateGroup = page.getByRole('region', { name: 'Garden gate' });
  await expect(gateGroup.getByRole('link')).toHaveText(['Garden gate', 'Oil the latch']);
  await expect(page.getByText('Measure the hinge')).toHaveCount(0);

  await active.getByRole('link', { name: /Find a replacement hinge/ }).click();
  await expect(page.getByRole('heading', { name: 'Garden gate' })).toBeVisible();
  const task = page.getByRole('listitem').filter({ hasText: 'Find a replacement hinge' });
  await expect(task).toBeFocused();
  await task.getByRole('button', { name: 'Mark done' }).click();
  await expect(task).toContainText('Done');
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(active.getByRole('link', { name: /Oil the latch/ })).toBeVisible();
  await expect(page.getByText('Find a replacement hinge')).toHaveCount(0);
});

test('browses Captures and Initiatives from the Library on Focus', async ({ page }) => {
  const gate = await saveCapture(page.request, 'Check how the gate fits after rain.', 'Garden gate');
  await page.goto('/home');
  const library = page.getByRole('region', { name: 'Library' });
  await library.getByRole('link', { name: 'Captures' }).click();
  await expect(page.getByRole('heading', { name: 'Captures' })).toBeVisible();
  await page.getByRole('link', { name: /Garden gate.*Check how the gate fits after rain/ }).click();
  await expect(page).toHaveURL(new RegExp(gate + '$'));
  await expect(page.getByRole('region', { name: 'Thread' })).toContainText('Check how the gate fits after rain.');

  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await library.getByRole('link', { name: 'Initiatives' }).click();
  await expect(page.getByRole('heading', { name: 'Initiatives' })).toBeVisible();
  await expect(page.getByText('No Initiatives yet.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Initiatives' })).toBeVisible();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(library).toBeVisible();
});
