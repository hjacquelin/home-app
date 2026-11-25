import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { createApp } from './app.ts';
import { FakePaseo } from './fake-paseo.ts';

test('ticket drafting requires an approved Spec and an explicit AI launch', async () => {
  const repository = mkdtempSync(join(tmpdir(), 'home-ticket-test-'));
  const paseo = new FakePaseo();
  const databasePath = join(repository, 'home.sqlite');
  const dedicated = join(repository, 'dedicated');
  mkdirSync(join(dedicated, 'docs', 'agents'), { recursive: true });
  writeFileSync(join(dedicated, 'docs/agents/issue-tracker.md'), '# Issue tracker: Local Markdown\n\n.scratch/<feature-slug>/issues/<NN>-<slug>.md');
  const ai = { paseo, repository, resultDirectory: join(repository, 'results'),
    initiativeProjects: {} as Record<string, { repository: string; projectId: string }> };
  let app = createApp({ databasePath, ai });
  try {
    const capture = (await app.inject({
      method: 'POST', url: '/api/captures', payload: { text: 'Fix the gate', requestId: randomUUID() },
    })).json();
    const initiative = (await app.inject({
      method: 'POST', url: `/api/topics/${capture.id}/captures/${capture.captures[0].id}/initiative`,
      payload: { title: 'Repair the gate', summary: 'Keep the gate usable', specReference: 'https://example.com/spec' },
    })).json();
    ai.initiativeProjects[initiative.id] = { repository: dedicated, projectId: 'gate-project' };
    const base = '/api/topics/' + initiative.id;
    const run = () => app.inject({ method: 'POST', url: base + '/ticket-drafting/runs' });
    expect((await run()).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: base + '/spec/approve' })).statusCode).toBe(200);
    expect(paseo.launches).toHaveLength(0);
    expect((await run()).statusCode).toBe(202);
    expect(paseo.launches).toHaveLength(1);
    expect(paseo.launches[0]).toMatchObject({ ticketDraft: { specReference: 'https://example.com/spec' } });
    expect((await run()).statusCode).toBe(202);
    expect(paseo.launches).toHaveLength(1);
    expect(paseo.workspaces).toMatchObject([{ repository: dedicated, projectId: 'gate-project' }]);
    const launch = paseo.launches[0];
    const finish = (turnId: string, result: object) => paseo.emit(launch.agentId, {
      status: 'turn-ended', agentId: launch.agentId, turnId, outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, runId: launch.id, agentId: launch.agentId, ...result }),
    });
    finish('proposal', { kind: 'report', reportMarkdown: 'Please approve the proposal.' });
    expect((await app.inject('/api/reports/pending')).json()).toEqual([]);

    const folder = '.scratch/implementation-' + launch.id + '/issues';
    const reference = folder + '/01-repair.md';
    const markdown = '# Repair the gate\n\nStatus: ready-for-agent\n\nBlocked by: None\n';
    finish('forged', { kind: 'published_tickets', reportMarkdown: 'Approved.', tickets: [reference] });
    expect((await app.inject('/api/reports/pending')).json()).toEqual([]);
    const proposalUrl = base + '/ticket-drafting/proposal';
    const approve = (revision: string) => app.inject({ method: 'POST', url: proposalUrl, payload: { revision } });

    const tickets = [{ number: '01', slug: 'repair', markdown }];
    for (const invalid of [
      [{ number: '01', slug: 'repair', markdown: markdown.replace('ready-for-agent', 'ready-for-human') }],
      [{ number: '01', slug: 'repair', markdown: markdown.replace('Blocked by: None', 'Blocked by: 02') }],
      [{ number: '01', slug: '../repair', markdown }],
      [{ slug: 'repair', markdown, number: 2 }],
    ]) {
      finish(randomUUID(), { kind: 'ticket_proposal', tickets: invalid });
      expect((await app.inject(proposalUrl)).statusCode).toBe(404);
    }
    finish('first', { kind: 'ticket_proposal', tickets });
    const first = (await app.inject(proposalUrl)).json();
    finish('second', { kind: 'ticket_proposal', tickets: [{ ...tickets[0], markdown: markdown + '\nUse brass.' }] });
    const second = (await app.inject(proposalUrl)).json();
    expect(second.revision).not.toBe(first.revision);
    expect((await approve(first.revision)).statusCode).toBe(409);
    expect(existsSync(join(dedicated, reference))).toBe(false);

    await app.close();
    app = createApp({ databasePath, ai });
    expect((await approve(second.revision)).statusCode).toBe(200);
    expect((await approve(second.revision)).statusCode).toBe(200);
    const reopened = (await app.inject(base)).json();
    const report = reopened.thread.find((entry: { kind: string }) => entry.kind === 'report');
    expect(report).toMatchObject({ session: { nativeUrl: expect.stringContaining(launch.agentId) } });
    expect(report.tickets).toEqual([{ label: '01-repair.md', href: '/api/reports/' + launch.id + '/tickets/0' }]);
    expect((await app.inject(report.tickets[0].href)).body).toBe(markdown + '\nUse brass.');
  } finally {
    await app.close();

  }
});
test('Home fails closed when the Paseo adapter cannot isolate ticket drafts', async () => {
  const paseo = new class extends FakePaseo {
    override readonly supportsIsolatedTicketDrafts = false;
  }();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: 'C:/Home' } });
  try {
    const capture = (await app.inject({
      method: 'POST', url: '/api/captures', payload: { text: 'Fix the gate', requestId: randomUUID() },
    })).json();
    const initiative = (await app.inject({
      method: 'POST', url: `/api/topics/${capture.id}/captures/${capture.captures[0].id}/initiative`,
      payload: { title: 'Repair the gate', summary: 'Keep it usable', specReference: 'https://example.com/spec' },
    })).json();
    const base = '/api/topics/' + initiative.id;
    expect((await app.inject({ method: 'POST', url: base + '/spec/approve' })).statusCode).toBe(200);
    const start = await app.inject({ method: 'POST', url: base + '/ticket-drafting/runs' });
    expect(start.statusCode).toBe(503);
    expect(start.json().message).toContain('cannot isolate ticket drafts from tracker writes');
    expect(paseo.launches).toHaveLength(0);
    expect(paseo.workspaces).toHaveLength(0);
  } finally {
    await app.close();
  }
});
