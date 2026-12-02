import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { expect, it } from 'vitest';
import { createApp } from './app.ts';
import { FakePaseo } from './fake-paseo.ts';

async function addTask(app: FastifyInstance, owner: 'ai' | 'user', text: string, topicUrl?: string) {
  if (!topicUrl) {
    const capture = await app.inject({
      method: 'POST', url: '/api/captures', payload: { text: 'The garden gate sticks', requestId: randomUUID() },
    });
    topicUrl = '/api/topics/' + capture.json().id;
  }
  const added = await app.inject({
    method: 'POST', url: topicUrl + '/tasks', payload: { owner, text, requestId: randomUUID() },
  });
  expect(added.statusCode).toBe(201);
  return { topicUrl, runUrl: topicUrl + '/tasks/' + added.json().thread.at(-1).id + '/runs' };
}

it('starts only explicitly selected AI tasks and uses one workspace for separate Topic sessions', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: 'C:/Home', projectId: 'home' } });
  try {
    const { topicUrl, runUrl } = await addTask(app, 'ai', 'Compare replacement hinges');
    const user = await addTask(app, 'user', 'Measure the hinge', topicUrl);
    const other = await addTask(app, 'ai', 'Compare paint colors', topicUrl);
    expect((await app.inject({ method: 'POST', url: user.runUrl })).statusCode).toBe(409);
    expect(paseo.launches).toHaveLength(0);
    const launch = await app.inject({ method: 'POST', url: runUrl });
    expect(launch.statusCode).toBe(202);
    const session = launch.json().thread.find(({ text }: { text: string }) => text === 'Compare replacement hinges').run;
    expect(paseo.launches[0]).toMatchObject({ task: 'Compare replacement hinges' });
    expect(paseo.launches[0].context).toContain('The garden gate sticks');
    expect(paseo.workspaces).toMatchObject([{ repository: 'C:/Home', projectId: 'home' }]);
    expect(session.session).toMatchObject({
      nativeUrl: 'paseo://h/local%20pc/agent/' + paseo.launches[0].agentId,
      browserUrl: 'https://app.paseo.sh/h/local%20pc/agent/' + paseo.launches[0].agentId,
    });
    await app.inject({ method: 'POST', url: runUrl });
    expect(paseo.launches).toHaveLength(1);
    expect((await app.inject({ method: 'POST', url: other.runUrl })).statusCode).toBe(202);
    expect(paseo.workspaces).toHaveLength(1);
    expect(paseo.launches[1].workspaceId).toBe(paseo.launches[0].workspaceId);
    expect(paseo.launches[1].agentId).not.toBe(paseo.launches[0].agentId);
  } finally {
    await app.close();
  }
});

it('keeps ambiguous or invalid results open and saves a valid successful report exactly once', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: 'C:/Home' } });
  try {
    const { topicUrl, runUrl } = await addTask(app, 'ai', 'Compare replacement hinges');
    await app.inject({ method: 'POST', url: runUrl });
    const { id, agentId } = paseo.launches[0];
    const report = { version: 1, runId: id, kind: 'report', reportMarkdown: 'The brass hinge fits.' };
    const turn = {
      status: 'turn-ended' as const, agentId, turnId: 'turn-1', outcome: 'completed' as const,
      finalMessage: JSON.stringify(report),
    };

    paseo.emit(agentId, { status: 'awaiting-permission' });
    expect((await app.inject(topicUrl)).json().thread.at(-1)).toMatchObject({
      status: 'open', run: { status: 'awaiting-permission' },
    });

    for (const invalid of [
      { ...turn, outcome: 'canceled' as const },
      { ...turn, outcome: 'failed' as const },
      { ...turn, agentId: randomUUID() },
      { ...turn, finalMessage: JSON.stringify({ ...report, runId: randomUUID() }) },
      { ...turn, finalMessage: JSON.stringify({ ...report, reportMarkdown: '  ' }) },
      { ...turn, finalMessage: JSON.stringify({ ...report, agentId: randomUUID() }) },
      { ...turn, finalMessage: JSON.stringify({ ...report, version: 2 }) },
      { ...turn, finalMessage: JSON.stringify({ ...report, kind: 'ticket-draft' }) },
      { ...turn, finalMessage: JSON.stringify({ ...report, reportMarkdown: 'a'.repeat(128_000) }) },
      { ...turn, finalMessage: 'Could you share the hinge size?' },
    ]) {
      paseo.emit(agentId, invalid);
      expect((await app.inject(topicUrl)).json().thread.at(-1).status).toBe('open');
      expect((await app.inject('/api/reports/pending')).json()).toEqual([]);
    }

    const fenced = { ...turn, finalMessage: ['```JSON', JSON.stringify(report), '```'].join('\n') };
    paseo.emit(agentId, fenced, fenced);
    const pending = (await app.inject('/api/reports/pending')).json();
    expect(pending).toMatchObject([{ id, text: report.reportMarkdown, reviewedAt: null }]);
    expect((await app.inject(topicUrl)).json().thread.slice(-2)).toMatchObject([
      { kind: 'task', status: 'done' },
      { id, kind: 'report', text: report.reportMarkdown, reviewedAt: null },
    ]);
    expect((await app.inject('/api/reports/' + id)).json()).toMatchObject({ id, reviewedAt: null });
    expect((await app.inject('/api/reports/pending')).json()).toHaveLength(1);

    await app.inject({ method: 'POST', url: '/api/reports/' + id + '/review' });
    paseo.emit(agentId, turn);
    expect((await app.inject('/api/reports/pending')).json()).toEqual([]);
    const saved = (await app.inject(topicUrl)).json().thread.at(-1);
    expect(saved).toMatchObject({ id, kind: 'report', text: report.reportMarkdown, session: pending[0].session });
    expect(saved.reviewedAt).toEqual(expect.any(String));
  } finally {
    await app.close();
  }
});
it('completes a run with its selected context after the included Topic is archived', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: 'C:/Home' } });
  try {
    const { runUrl } = await addTask(app, 'ai', 'Compare hinges');
    const capture = async (text: string) => (await app.inject({
      method: 'POST', url: '/api/captures', payload: { text, requestId: randomUUID() },
    })).json().id;
    const included = await capture('Include the hinge dimensions');
    await capture('Private unrelated note');
    expect((await app.inject({ method: 'POST', url: runUrl, payload: { includedTopicIds: ['bad'] } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: runUrl, payload: { includedTopicIds: [included, included] } })).statusCode).toBe(202);
    expect(paseo.launches).toHaveLength(1);
    expect(paseo.launches[0].context).toContain('Include the hinge dimensions');
    expect(paseo.launches[0].context).not.toContain('Private unrelated note');

    const contextUrl = '/api/topics/' + included;
    expect((await app.inject({ method: 'POST', url: contextUrl + '/archive' })).statusCode).toBe(200);
    const { id: runId, agentId } = paseo.launches[0];
    paseo.emit(agentId, {
      status: 'turn-ended', agentId, turnId: 'after-archive', outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, runId, kind: 'report', reportMarkdown: 'Use a 75 mm hinge.' }),
    });
    const reports = (await app.inject('/api/reports/pending')).json();
    expect(reports).toMatchObject([{ text: 'Use a 75 mm hinge.' }]);
    expect((await app.inject('/api/reports/' + reports[0].id)).json()).toMatchObject({
      text: 'Use a 75 mm hinge.',
    });
  } finally {
    await app.close();
  }
});
it('keeps a repository-only Initiative override out of the global Paseo project', async () => {
  const paseo = new FakePaseo();
  const initiativeProjects: Record<string, { repository: string }> = {};
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: 'C:/Home', projectId: 'home', initiativeProjects } });
  try {
    const source = (await app.inject({
      method: 'POST', url: '/api/captures', payload: { text: 'The gate', requestId: randomUUID() },
    })).json();
    const initiative = (await app.inject({
      method: 'POST', url: '/api/topics/' + source.id + '/captures/' + source.captures[0].id + '/initiative',
      payload: { title: 'Gate', summary: 'Repair the hinge' },
    })).json();
    initiativeProjects[initiative.id] = { repository: 'C:/Gate' };
    const { runUrl } = await addTask(app, 'ai', 'Compare hinges', '/api/topics/' + initiative.id);
    expect((await app.inject({ method: 'POST', url: runUrl })).statusCode).toBe(202);
    expect(paseo.workspaces).toMatchObject([{ repository: 'C:/Gate', projectId: null }]);
  } finally {
    await app.close();
  }
});
it('preserves the SQLite error when a failed write already rolled back its transaction', async () => {
  const paseo = new FakePaseo();
  const databasePath = join(mkdtempSync(join(tmpdir(), 'home-rollback-')), 'home.sqlite');
  const app = createApp({ databasePath, ai: { paseo, repository: 'C:/Home' } });
  const fixtureDatabase = new DatabaseSync(databasePath);
  try {
    const { runUrl } = await addTask(app, 'ai', 'Compare hinges');
    fixtureDatabase.exec(`
      CREATE TRIGGER fixture_rollback BEFORE INSERT ON ai_runs
      BEGIN SELECT RAISE(ROLLBACK, 'fixture write rolled back'); END;
    `);
    const failed = await app.inject({ method: 'POST', url: runUrl });
    expect(failed.statusCode).toBe(500);
    expect(failed.json().message).toBe('fixture write rolled back');
    expect(paseo.launches).toHaveLength(0);
    fixtureDatabase.exec('DROP TRIGGER fixture_rollback');
    expect((await app.inject({ method: 'POST', url: runUrl })).statusCode).toBe(202);
    expect(paseo.launches).toHaveLength(1);
  } finally {
    fixtureDatabase.close();
    await app.close();
  }
});

it('rolls back the report when task completion fails and accepts a later retry', async () => {
  const paseo = new FakePaseo();
  const databasePath = join(mkdtempSync(join(tmpdir(), 'home-report-')), 'home.sqlite');
  const app = createApp({ databasePath, ai: { paseo, repository: 'C:/Home' } });
  const fixtureDatabase = new DatabaseSync(databasePath);
  try {
    const { runUrl, topicUrl } = await addTask(app, 'ai', 'Compare hinges');
    expect((await app.inject({ method: 'POST', url: runUrl })).statusCode).toBe(202);
    const { id, agentId } = paseo.launches[0];
    const turn = {
      status: 'turn-ended' as const, agentId, turnId: 'first', outcome: 'completed' as const,
      finalMessage: JSON.stringify({ version: 1, runId: id, kind: 'report', reportMarkdown: 'Use brass.' }),
    };
    fixtureDatabase.exec(`
      CREATE TRIGGER fixture_completion BEFORE UPDATE OF completed_at ON tasks
      BEGIN SELECT RAISE(ABORT, 'fixture completion failed'); END;
    `);
    paseo.emit(agentId, turn);
    expect((await app.inject('/api/reports/' + id)).statusCode).toBe(404);
    expect((await app.inject('/api/reports/pending')).json()).toEqual([]);
    expect((await app.inject(topicUrl)).json().thread.at(-1)).toMatchObject({ kind: 'task', status: 'open' });

    fixtureDatabase.exec('DROP TRIGGER fixture_completion');
    paseo.emit(agentId, { ...turn, turnId: 'retry' });
    expect((await app.inject(topicUrl)).json().thread.slice(-2)).toMatchObject([
      { kind: 'task', status: 'done', run: { status: 'completed' } },
      { kind: 'report', id, text: 'Use brass.' },
    ]);
  } finally {
    fixtureDatabase.close();
    await app.close();
  }
});

it.each([
  { fault: 'missing Topic', status: 404, message: 'Task not found.' },
  { fault: 'missing task', status: 404, message: 'Task not found.' },
  { fault: 'other Topic’s task', status: 404, message: 'Task not found.' },
  { fault: 'missing Paseo configuration', status: 503, message: 'Paseo is not configured.' },
  { fault: 'non-array context', status: 400, message: 'Choose valid Topics to include.' },
  { fault: 'missing included Topic', status: 404, message: 'An included Topic was not found.' },
  { fault: 'archived included Topic', status: 409, message: 'Restore the included Topics before using them as AI context.' },
])('rejects a run with $fault before dispatch', async ({ fault, status, message }) => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ...(fault !== 'missing Paseo configuration' && { ai: { paseo, repository: 'C:/Home' } }) });
  try {
    const { runUrl, topicUrl } = await addTask(app, 'ai', 'Compare hinges');
    const other = await addTask(app, 'ai', 'Compare paint');
    let url = runUrl;
    let payload: { includedTopicIds: unknown } | undefined;
    switch (fault) {
      case 'missing Topic': url = runUrl.replace(topicUrl, '/api/topics/' + randomUUID()); break;
      case 'missing task': url = topicUrl + '/tasks/' + randomUUID() + '/runs'; break;
      case 'other Topic’s task': url = other.runUrl.replace(other.topicUrl, topicUrl); break;
      case 'non-array context': payload = { includedTopicIds: other.topicUrl.split('/').at(-1) }; break;
      case 'missing included Topic': payload = { includedTopicIds: [randomUUID()] }; break;
      case 'archived included Topic':
        expect((await app.inject({ method: 'POST', url: other.topicUrl + '/archive' })).statusCode).toBe(200);
        payload = { includedTopicIds: [other.topicUrl.split('/').at(-1)] };
        break;
    }
    const response = await app.inject({ method: 'POST', url, payload });
    expect(response.statusCode).toBe(status);
    expect(response.json()).toEqual({ message });
    expect(paseo.workspaces).toEqual([]);
    expect(paseo.launches).toEqual([]);
  } finally {
    await app.close();
  }
});

it.each([
  { repository: 'C:/Other', projectId: 'home' },
  { repository: 'C:/Home', projectId: 'another-project' },
])('preserves the Topic workspace after its configuration changes to %j', async changed => {
  const paseo = new FakePaseo();
  const initiativeProjects: Record<string, { repository: string; projectId: string }> = {};
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: 'C:/Home', projectId: 'home', initiativeProjects } });
  try {
    const first = await addTask(app, 'ai', 'Compare hinges');
    expect((await app.inject({ method: 'POST', url: first.runUrl })).statusCode).toBe(202);
    const second = await addTask(app, 'ai', 'Compare paint', first.topicUrl);
    initiativeProjects[first.topicUrl.split('/').at(-1)!] = changed;

    const rejected = await app.inject({ method: 'POST', url: second.runUrl });
    expect(rejected.statusCode).toBe(409);
    expect(rejected.json()).toEqual({ message: 'This Topic already has a Paseo workspace in a different project.' });
    expect(paseo.workspaces).toHaveLength(1);
    expect(paseo.launches).toHaveLength(1);
  } finally {
    await app.close();
  }
});

it('keeps an archived report available and preserves its unread state until restoration', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: 'C:/Home', model: 'configured-model' } });
  try {
    const { runUrl, topicUrl } = await addTask(app, 'ai', 'Compare hinges');
    expect((await app.inject({ method: 'POST', url: runUrl })).statusCode).toBe(202);
    const { id, agentId, model } = paseo.launches[0];
    expect(model).toBe('configured-model');
    paseo.emit(agentId, {
      status: 'turn-ended', agentId, turnId: 'report', outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, runId: id, agentId, kind: 'report', reportMarkdown: 'Use brass.' }),
    });
    const reportUrl = '/api/reports/' + id;
    const review = (url: string) => app.inject({ method: 'POST', url: url + '/review' });
    const missing = await review('/api/reports/' + randomUUID());
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ message: 'Report not found.' });

    expect((await app.inject({ method: 'POST', url: topicUrl + '/archive' })).statusCode).toBe(200);
    expect((await app.inject(reportUrl)).json()).toMatchObject({ topicArchived: true, reviewedAt: null, text: 'Use brass.' });
    expect((await review(reportUrl)).statusCode).toBe(409);
    expect((await app.inject(reportUrl)).json().reviewedAt).toBeNull();

    expect((await app.inject({ method: 'POST', url: topicUrl + '/restore' })).statusCode).toBe(200);
    expect((await review(reportUrl)).statusCode).toBe(204);
    expect((await app.inject(reportUrl)).json()).toMatchObject({ topicArchived: false, reviewedAt: expect.any(String) });
  } finally {
    await app.close();
  }
});
