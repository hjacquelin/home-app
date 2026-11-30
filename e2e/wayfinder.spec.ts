import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { createApp } from '../src/server/app.ts';
import { FakePaseo } from '../src/server/fake-paseo.ts';

test('reopens a Wayfinder map and ticket from the source Capture on a mobile viewport', async ({ page }, testInfo) => {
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
    const { id } = await saved.json();
    await page.goto(url + '/topics/' + id);
    await page.getByText('Capture actions', { exact: true }).click();
    await page.getByRole('button', { name: 'Explore with Wayfinder' }).click();
    await expect(page.getByRole('link', { name: 'Open in Paseo', exact: true })).toBeVisible();
    const { id: runId, agentId } = paseo.launches[0];
    paseo.emit(agentId, {
      status: 'turn-ended', agentId, turnId: 'chart-result', outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, runId, agentId, kind: 'wayfinder_map', path: '.scratch/garden/map.md' }),
    });
    await page.getByRole('link', { name: 'Garden exploration' }).click();
    await expect(page.getByRole('heading', { name: 'Garden exploration' })).toBeVisible();
    await page.getByRole('link', { name: 'Choose a bed' }).click();
    await expect(page.getByRole('heading', { name: 'Choose a bed' })).toBeVisible();
    await page.getByRole('link', { name: 'Source Capture' }).click();
    await expect(page.getByTestId('original-capture')).toHaveText('Try a garden by the south wall');
  } finally {
    await app.close();
  }
});
