import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { test } from './fixtures.ts';

test('adds tasks with either owner and sees them open after reopening the Thread', async ({ page }) => {
  await page.goto('/capture');
  await page.getByRole('textbox', { name: 'Your thought' }).fill('Work on the gate');
  await page.getByRole('button', { name: 'Save Capture' }).click();

  for (const task of [
    { text: 'Measure the hinge', owner: 'You' },
    { text: 'Compare replacement hinges', owner: 'AI' },
  ]) {
    await page.getByRole('button', { name: 'Add to Topic' }).click();
    await page.getByRole('button', { name: 'Add a task' }).click();
    await page.getByRole('textbox', { name: 'Task description' }).fill(task.text);
    await page.getByLabel('Task owner').selectOption({ label: task.owner });
    await page.getByRole('button', { name: 'Save task' }).click();
    await expect(page.getByRole('status')).toHaveText('Task saved.');
  }

  await page.reload();
  const tasks = page.getByRole('region', { name: 'Thread' }).getByRole('listitem');
  await expect(tasks.nth(1)).toContainText('Measure the hinge');
  await expect(tasks.nth(1)).toContainText('You · Open');
  await expect(tasks.nth(2)).toContainText('Compare replacement hinges');
  await expect(tasks.nth(2)).toContainText('AI · Open');
});

test('manually marks either owner’s task done from the Thread and reopens it', async ({ page }) => {
  const saved = await page.request.post('/api/captures', {
    data: { text: 'Work on the gate', requestId: randomUUID() },
  });
  const { id } = await saved.json();
  for (const task of [
    { text: 'Measure the hinge', owner: 'user' },
    { text: 'Compare replacement hinges', owner: 'ai' },
  ]) {
    const added = await page.request.post('/api/topics/' + id + '/tasks', {
      data: { ...task, requestId: randomUUID() },
    });
    expect(added.ok()).toBe(true);
  }

  await page.goto('/topics/' + id);
  const entries = page.getByRole('region', { name: 'Thread' }).getByRole('listitem');
  for (const name of ['Measure the hinge', 'Compare replacement hinges']) {
    const task = entries.filter({ hasText: name });
    await task.getByRole('button', { name: 'Mark done' }).click();
    await expect(task).toContainText('Done');
  }
  await page.reload();
  await expect(entries.filter({ hasText: 'Measure the hinge' })).toContainText('You · Done');
  await expect(entries.filter({ hasText: 'Compare replacement hinges' })).toContainText('AI · Done');
  await expect(page.getByRole('button', { name: 'Mark done' })).toHaveCount(0);
});
