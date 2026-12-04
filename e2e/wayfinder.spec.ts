import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { createApp } from '../src/server/app.ts';
import { FakePaseo } from '../src/server/fake-paseo.ts';

test('launches from the whole Thread and reopens its Wayfinder map and ticket', async ({ page }, testInfo) => {
  const tracker = testInfo.outputPath('tracker');
  const effort = join(tracker, '.scratch', 'garden');
  mkdirSync(join(effort, 'issues'), { recursive: true });
  writeFileSync(join(effort, 'map.md'), '# Garden exploration\n\nLabels: wayfinder:map\n\n[Choose a bed](issues/01-bed.md)');
  writeFileSync(join(effort, 'issues', '01-bed.md'), '# Choose a bed\n\nUse the south wall.');
  const paseo = new FakePaseo();
  const app = createApp({
    databasePath: ':memory:', assetsPath: resolve('dist'), ai: { paseo, repository: tracker },
  });
  try {
    const url = await app.listen({ host: '127.0.0.1', port: 0 });
    const saved = await page.request.post(url + '/api/captures', {
      data: { text: 'Try a garden by the south wall', requestId: randomUUID() },
    });
    const { id, captures } = await saved.json();
    const initiative = await (await page.request.post(url + `/api/topics/${id}/captures/${captures[0].id}/initiative`, { data: { title: 'Garden work', summary: 'Plan the garden' } })).json();
    await page.goto(url + '/topics/' + initiative.id);
    await expect(page.getByRole('button', { name: 'Explore with Wayfinder' })).toBeVisible();
    await page.getByRole('button', { name: 'Explore with Wayfinder' }).click();
    await expect(page.getByRole('link', { name: 'Open in Paseo', exact: true })).toBeVisible();
    expect(JSON.parse(paseo.launches[0].context).topic.id).toBe(initiative.id);
    await page.request.post(url + '/api/topics/' + initiative.id + '/archive');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Explore with Wayfinder' })).toHaveCount(0);
    expect((await page.request.post(url + '/api/topics/' + initiative.id + '/wayfinder', { data: { requestId: randomUUID() } })).status()).toBe(409);
    await page.request.post(url + '/api/topics/' + id + '/captures', { data: { text: 'Plant herbs', requestId: randomUUID() } });
    await page.request.post(url + '/api/topics/' + id + '/notes', { data: { kind: 'reflection', text: 'The wall gets sun', requestId: randomUUID() } });
    await page.goto(url + '/topics/' + id);
    await expect(page.getByText('Capture actions', { exact: true })).toHaveCount(2);
    await page.getByText('Capture actions', { exact: true }).first().click();
    await expect(page.getByRole('button', { name: 'Explore with Wayfinder' })).toHaveCount(1);
    await page.getByRole('button', { name: 'Explore with Wayfinder' }).click();
    await expect(page.getByRole('link', { name: 'Open in Paseo', exact: true })).toBeVisible();
    const { id: runId, agentId, context } = paseo.launches[1];
    expect(JSON.parse(context)).toMatchObject({ topic: { id, thread: expect.arrayContaining([
      expect.objectContaining({ text: 'Try a garden by the south wall' }),
      expect.objectContaining({ text: 'Plant herbs' }),
      expect.objectContaining({ text: 'The wall gets sun' }),
    ]) } });
    expect(JSON.parse(context)).not.toHaveProperty('capture');
    paseo.emit(agentId, {
      status: 'turn-ended', agentId, turnId: 'chart-result', outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, runId, agentId, kind: 'wayfinder_map', path: '.scratch/garden/map.md' }),
    });
    await page.getByRole('link', { name: 'Garden exploration' }).click();
    await expect(page.getByRole('heading', { name: 'Garden exploration' })).toBeVisible();
    await page.getByRole('link', { name: 'Choose a bed' }).click();
    await expect(page.getByRole('heading', { name: 'Choose a bed' })).toBeVisible();
    await page.getByRole('link', { name: 'Source Topic' }).click();
    await expect(page.getByTestId('original-capture')).toHaveText('Try a garden by the south wall');
  } finally {
    await app.close();
  }
});
