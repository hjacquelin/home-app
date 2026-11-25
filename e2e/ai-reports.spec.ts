import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { test } from './fixtures.ts';

for (const origin of ['Home', 'Topic']) {
  test('reviews a report and returns to ' + origin, async ({ page, paseo }) => {
    const capture = await page.request.post('/api/captures', {
      data: { text: 'The garden gate sticks', requestId: randomUUID() },
    });
    const { id } = await capture.json();
    await page.request.post('/api/topics/' + id + '/tasks', {
      data: { owner: 'ai', text: 'Compare replacement hinges', requestId: randomUUID() },
    });
    await page.request.post('/api/captures', {
      data: { text: 'The hinge is 75 mm long', requestId: randomUUID() },
    });
    const topic = '/topics/' + id;
    await page.goto(topic);
    await page.getByRole('button', { name: 'Run with AI' }).click();
    await page.getByRole('checkbox', { name: 'The hinge is 75 mm long' }).check();
    await page.getByRole('button', { name: 'Start AI task' }).click();
    await expect.poll(() => paseo.launches.length).toBe(1);
    const { id: runId, agentId, context } = paseo.launches[0];
    expect(context).toContain('The hinge is 75 mm long');
    const browserUrl = 'https://app.paseo.sh/h/local%20pc/agent/' + agentId;
    await expect(page.getByRole('link', { name: 'Open Paseo in browser' })).toHaveAttribute('href', browserUrl);
    await expect(page.getByRole('link', { name: 'Open in Paseo' })).toHaveAttribute(
      'href', 'paseo://h/local%20pc/agent/' + agentId,
    );

    paseo.emit(agentId, {
      status: 'turn-ended', agentId, turnId: 'turn-1', outcome: 'completed',
      finalMessage: JSON.stringify({
        version: 1, runId, kind: 'report', reportMarkdown: 'The brass hinge fits.',
      }),
    });

    if (origin === 'Home') {
      await page.getByRole('link', { name: 'Home', exact: true }).click();
    }
    const region = origin === 'Home' ? 'AI results awaiting review' : 'Resume summary';
    const summary = page.getByRole('region', { name: region });
    const queued = summary.getByRole('link', { name: 'Compare replacement hinges' });
    await queued.click();
    const reportUrl = page.url();
    await expect(page.getByRole('heading', { name: 'Compare replacement hinges' })).toBeVisible();
    await expect(page.getByText('The brass hinge fits.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open Paseo in browser' })).toHaveAttribute('href', browserUrl);
    await page.goBack();
    await expect(queued).toBeVisible();

    await queued.click();
    await page.reload();
    await expect(page).toHaveURL(reportUrl);
    await page.getByRole('button', { name: 'Mark as reviewed' }).click();
    await expect(page).toHaveURL(origin === 'Home' ? /\/home$/ : new RegExp(topic + '$'));
    if (origin === 'Home') {
      await expect(summary).toHaveCount(0);
      await page.goto(topic);
    } else {
      await expect(queued).toHaveCount(0);
      await expect(summary).toBeVisible();
    }

    const reviewed = page.getByRole('region', { name: 'Thread' }).getByRole('listitem').last();
    await expect(reviewed).toContainText('Reviewed');
    await reviewed.getByRole('link', { name: 'Compare replacement hinges' }).click();
    await expect(page.getByText('The brass hinge fits.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open Paseo in browser' })).toHaveAttribute('href', browserUrl);
  });
}
