import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { createApp } from '../src/server/app.ts';
import { FakePaseo } from '../src/server/fake-paseo.ts';

test('finds the personal workflow exploration and implementation from Home after a live backup and restore', async ({ page }, testInfo) => {
  const tracker = testInfo.outputPath('tracker');
  const effort = join(tracker, '.scratch', 'personal-workflow');
  const mapTitle = 'Find a personal workflow worth trying';
  const specTitle = 'Personal workflow experiment';
  const decision = 'Define what makes capture feel effortless';
  const child = '01-define-low-friction-capture.md';
  const source = process.env.HOME_DOGFOOD_EXPLORATION_PATH;
  mkdirSync(join(effort, 'issues'), { recursive: true });
  mkdirSync(join(tracker, 'docs/agents'), { recursive: true });
  writeFileSync(join(tracker, 'docs/agents/issue-tracker.md'),
    '# Issue tracker: Local Markdown\n\n.scratch/<feature-slug>/issues/<NN>-<slug>.md');
  const markdown = '# Build Capture\n\nStatus: ready-for-agent\n\nBlocked by: None\n';
  for (const [path, fixture] of [
    ['map.md', `# ${mapTitle}\n\nLabels: wayfinder:map\n\n[${decision}](issues/${child})`],
    ['spec.md', `# ${specTitle}`],
    ['issues/' + child, `# ${decision}`],
  ]) {
    writeFileSync(join(effort, path), source ? readFileSync(join(source, path)) : fixture);
  }
  const livePath = testInfo.outputPath('live.sqlite');
  const backupPath = testInfo.outputPath('backup.sqlite');
  const restoredPath = testInfo.outputPath('restored.sqlite');
  const paseo = new FakePaseo();
  const open = (databasePath: string) => createApp({
    databasePath, repoPath: tracker, assetsPath: resolve('dist'), ai: { paseo, repository: tracker },
  });
  const archive = (action: string, input: string, output: string) =>
    execFileSync(process.execPath, ['src/server/database-copy.ts', action, input, output], { encoding: 'utf8', stdio: 'pipe' });
  const captureText = 'Try a personal workflow for picking thoughts back up.';
  const initiativeTitle = 'Implement the personal workflow';
  const specReference = '.scratch/personal-workflow/spec.md';
  const thread = page.getByRole('region', { name: 'Thread' });

  const live = open(livePath);
  try {
    const url = await live.listen({ host: '127.0.0.1', port: 0 });
    await page.goto(url + '/capture');
    await page.getByRole('textbox', { name: 'Your thought' }).fill(captureText);
    await page.getByRole('button', { name: 'Save Capture' }).click();
    await page.getByRole('button', { name: 'Add to Topic' }).click();
    await page.getByRole('button', { name: 'Add a reflection' }).click();
    await page.getByRole('textbox', { name: 'Your reflection' }).fill('A short cue would help me find this again.');
    await page.getByRole('button', { name: 'Save reflection' }).click();
    await page.getByText('Capture actions', { exact: true }).click();
    await page.getByRole('button', { name: 'Explore with Wayfinder' }).click();
    await expect(thread.getByRole('link', { name: 'Open in Paseo', exact: true })).toBeVisible();
    const exploration = paseo.launches[0];
    paseo.emit(exploration.agentId, {
      status: 'turn-ended', agentId: exploration.agentId, turnId: 'exploration', outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, runId: exploration.id, agentId: exploration.agentId,
        kind: 'wayfinder_map', path: '.scratch/personal-workflow/map.md' }),
    });
    await thread.getByRole('link', { name: mapTitle }).click();
    await page.getByRole('link', { name: 'Open Spec' }).click();
    await expect(page.getByRole('heading', { name: specTitle })).toBeVisible();
    await page.getByRole('link', { name: 'Source Capture' }).click();

    await page.getByText('Capture actions', { exact: true }).click();
    await page.getByRole('button', { name: 'Start an Initiative' }).click();
    await page.getByRole('textbox', { name: 'Initiative name' }).fill(initiativeTitle);
    await page.getByRole('textbox', { name: 'Initiative summary' }).fill('Build Capture and ways back to unfinished work.');
    await page.getByRole('textbox', { name: 'Spec reference' }).fill(specReference);
    await page.getByRole('button', { name: 'Start Initiative' }).click();
    await page.getByRole('button', { name: 'Approve Spec' }).click();
    await page.getByText('More', { exact: true }).click();
    await page.getByRole('button', { name: 'Make Active' }).click();
    await expect(page.getByRole('button', { name: 'Clear Active' })).toBeVisible();
    await page.getByText('More', { exact: true }).click();
    await page.getByRole('button', { name: 'Draft implementation tickets' }).click();
    await page.getByRole('button', { name: 'Run with AI' }).click();
    await expect(thread.getByRole('link', { name: 'Open in Paseo', exact: true })).toBeVisible();
    const draft = paseo.launches[1];
    expect(draft.ticketDraft?.specReference).toBe(specReference);
    const ticket = '01-build-capture.md';
    paseo.emit(draft.agentId, {
      status: 'turn-ended', agentId: draft.agentId, turnId: 'publication', outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, runId: draft.id, agentId: draft.agentId,
        kind: 'ticket_proposal', tickets: [{ number: '01', slug: 'build-capture', markdown }] }),
    });
    await expect(page.getByText('Review and approve the ticket proposal in its Paseo session.')).toBeVisible();
    await expect(thread.getByRole('link', { name: ticket })).toHaveCount(0);
    const digest = createHash('sha256').update(JSON.stringify([[ticket, markdown]])).digest('hex');
    paseo.emit(draft.agentId, {
      status: 'turn-ended', agentId: draft.agentId, turnId: 'approval', outcome: 'completed',
      finalMessage: 'Acknowledged.', userMessage: 'Approve tickets ' + digest,
    });
    await expect(thread.getByRole('link', { name: ticket })).toBeVisible();
    archive('backup', livePath, backupPath);
    await page.getByText('More', { exact: true }).click();
    await page.getByRole('button', { name: 'Clear Active' }).click();
    await expect(page.getByRole('button', { name: 'Make Active' })).toBeVisible();
  } finally {
    await live.close();
  }

  archive('restore', backupPath, restoredPath);
  expect(() => archive('restore', backupPath, restoredPath)).toThrow();
  const restored = open(restoredPath);
  try {
    const url = await restored.listen({ host: '127.0.0.1', port: 0 });
    await page.goto(url + '/home');
    await expect(page.getByRole('region', { name: 'Active Topic' }).getByRole('heading', { name: initiativeTitle })).toBeVisible();
    await expect(page.getByRole('link', { name: /Draft implementation tickets/ })).toBeVisible();
    await page.getByRole('link', { name: 'Captures', exact: true }).click();
    await page.getByRole('link', { name: /picking thoughts back up/ }).click();
    await expect(page.getByTestId('original-capture')).toHaveText(captureText);
    await thread.getByRole('link', { name: mapTitle }).click();
    await page.getByRole('link', { name: decision }).click();
    await expect(page.getByRole('article')).toContainText(/capture/i);
    await page.getByRole('link', { name: 'Wayfinder map' }).click();
    await page.getByRole('link', { name: 'Open Spec' }).click();
    await expect(page.getByRole('heading', { name: specTitle })).toBeVisible();
    await page.getByRole('link', { name: 'Source Capture' }).click();
    await expect(thread).toContainText('A short cue would help me find this again.');
    await expect(thread.getByRole('link', { name: initiativeTitle })).toBeVisible();
    await page.getByRole('link', { name: 'Home', exact: true }).click();
    await page.getByRole('link', { name: 'Initiatives', exact: true }).click();
    await page.getByRole('link', { name: new RegExp(initiativeTitle) }).click();
    await expect(thread.getByRole('link', { name: 'Open Spec' })).toBeVisible();
    await expect(thread.getByRole('link', { name: 'Open in Paseo', exact: true })).toBeVisible();
    const ticketLink = thread.getByRole('link', { name: '01-build-capture.md' });
    expect(await (await page.request.get(url + await ticketLink.getAttribute('href'))).text()).toBe(markdown);
    await thread.getByRole('link', { name: 'Source Capture' }).click();
    await expect(page.getByTestId('original-capture')).toHaveText(captureText);
  } finally {
    await restored.close();
  }
});
