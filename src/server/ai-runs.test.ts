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
      { ...turn, finalMessage: 'Could you share the hinge size?' },
    ]) {
      paseo.emit(agentId, invalid);
      expect((await app.inject(topicUrl)).json().thread.at(-1).status).toBe('open');
      expect((await app.inject('/api/reports/pending')).json()).toEqual([]);
    }

    paseo.emit(agentId, turn, turn);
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
