import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
  mkdirSync(dedicated);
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
    mkdirSync(join(dedicated, folder), { recursive: true });
    const reference = folder + '/01-repair.md';
    writeFileSync(join(dedicated, reference), '# Repair the gate');
    finish('invalid', { kind: 'published_tickets', reportMarkdown: 'Decoy', tickets: ['.scratch/wayfinder/issues/01-repair.md'] });
    expect((await app.inject('/api/reports/pending')).json()).toEqual([]);

    await app.close();
    writeFileSync(launch.resultPath!, JSON.stringify({
      version: 1, agentId: launch.agentId, runId: launch.id, kind: 'published_tickets',
      reportMarkdown: 'Published the approved ticket.', tickets: [reference],
    }));
    app = createApp({ databasePath, ai });
    await app.ready();
    await expect.poll(async () => (await app.inject('/api/reports/pending')).json()).toHaveLength(1);
    const reopened = (await app.inject(base)).json();
    const report = reopened.thread.find((entry: { kind: string }) => entry.kind === 'report');
    expect(report).toMatchObject({ text: 'Published the approved ticket.', session: { nativeUrl: expect.stringContaining(launch.agentId) } });
    expect(report.tickets).toEqual([{ label: '01-repair.md', href: '/api/reports/' + launch.id + '/tickets/0' }]);
    expect((await app.inject(report.tickets[0].href)).body).toBe('# Repair the gate');
  } finally {
    await app.close();
    rmSync(repository, { recursive: true, force: true });
  }
});
