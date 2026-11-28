import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { expect, test } from 'vitest';
import type { Topic } from '../domain/workflow.ts';
import { createApp } from './app.ts';
import { FakePaseo } from './fake-paseo.ts';

function post(app: FastifyInstance, url: string, payload: object) {
  return app.inject({ method: 'POST', url, payload });
}

async function save(app: FastifyInstance, text: string) {
  return (await post(app, '/api/captures', { text, requestId: randomUUID() })).json<Topic>();
}

test('sending requires a current preview and shares only the exact selected wording', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: process.cwd() } });
  try {
    const topic = await save(app, '  Repair the gate.\nBefore winter.  ');
    await save(app, 'Private Capture');
    const url = '/api/topics/' + topic.id;
    await post(app, url + '/captures', { text: 'Private related Capture', requestId: randomUUID() });
    await post(app, url + '/notes', { kind: 'reflection', text: 'Forgot the measurements.', requestId: randomUUID() });
    await post(app, url + '/notes', { kind: 'takeaway', text: 'Keep a tape measure nearby.', requestId: randomUUID() });
    const captureId = topic.captures[0].id;
    const selection = { captureIds: [captureId], reflections: true, takeaways: false };
    const previewUrl = '/api/usage-review/preview';
    const preview = (await post(app, previewUrl, selection)).json<{ context: string; revision: string }>();
    expect(JSON.parse(preview.context)).toEqual({
      captures: [{ id: captureId, text: '  Repair the gate.\nBefore winter.  ' }],
      notes: [{ captureIds: [captureId], reflections: ['Forgot the measurements.'] }],
    });
    const takeawayPreview = (await post(app, previewUrl, {
      ...selection, reflections: false, takeaways: true,
    })).json<{ context: string }>();
    expect(JSON.parse(takeawayPreview.context).notes).toEqual([
      { captureIds: [captureId], takeaways: ['Keep a tape measure nearby.'] },
    ]);
    expect(paseo.launches).toHaveLength(0);

    const sendUrl = '/api/usage-review/runs';
    const send = { ...selection, requestId: randomUUID(), revision: preview.revision };
    expect((await post(app, sendUrl, { ...send, takeaways: true })).statusCode).toBe(409);
    await post(app, url + '/notes', { kind: 'reflection', text: 'Found the measurements.', requestId: randomUUID() });
    expect((await post(app, sendUrl, send)).statusCode).toBe(409);
    const current = (await post(app, previewUrl, selection)).json<typeof preview>();
    const confirmed = { ...send, revision: current.revision };
    expect((await post(app, sendUrl, confirmed)).statusCode).toBe(202);
    expect((await post(app, sendUrl, confirmed)).statusCode).toBe(202);
    expect(paseo.launches.map(run => run.context)).toEqual([current.context]);
  } finally {
    await app.close();
  }
});

test('only selected follow-up tasks from a completed review are created in their Topics', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: process.cwd() } });
  try {
    const topic = await save(app, 'Repair the gate.');
    const other = await save(app, 'Oil the hinges.');
    const outside = await save(app, 'Private Capture.');
    const selection = { captureIds: [topic.captures[0].id, other.captures[0].id] };
    const reviewUrl = '/api/usage-review';
    const { revision } = (await post(app, reviewUrl + '/preview', selection)).json<{ revision: string }>();
    const id = randomUUID();
    await post(app, reviewUrl + '/runs', { ...selection, requestId: id, revision });
    const runUrl = reviewUrl + '/runs/' + id;
    const launch = paseo.launches[0];
    const suggested = [
      { captureId: topic.captures[0].id, text: 'Leave the tape measure by the gate.' },
      { captureId: other.captures[0].id, text: 'Buy hinge oil.' },
    ];
    function finish(tasks: typeof suggested, turnId: string) {
      paseo.emit(launch.agentId, {
        agentId: launch.agentId, turnId, status: 'turn-ended', outcome: 'completed',
        finalMessage: JSON.stringify({
          version: 1, kind: 'usage-review', runId: id, themes: 'Small repairs',
          friction: 'Measurements may be hard to find.', tasks,
        }),
      });
    }

    finish([{ ...suggested[0], captureId: outside.captures[0].id }], 'outside');
    const invalid = await app.inject(runUrl);
    expect(invalid.statusCode).toBe(200);
    expect(invalid.json().result).toBeNull();
    finish(suggested, 'complete');
    const { result } = (await app.inject(runUrl)).json();
    expect(result).toMatchObject({ themes: 'Small repairs', friction: 'Measurements may be hard to find.', tasks: suggested });

    async function tasksFor(topicId: string) {
      return (await app.inject('/api/topics/' + topicId)).json<Topic>().thread.filter(entry => entry.kind === 'task');
    }
    expect(await tasksFor(topic.id)).toEqual([]);
    const taskIds = [result.tasks[0].id];
    expect((await post(app, runUrl + '/tasks', { taskIds: [...taskIds, randomUUID()] })).statusCode).toBe(400);
    expect(await tasksFor(topic.id)).toEqual([]);
    for (let replay = 0; replay < 2; replay++) {
      expect((await post(app, runUrl + '/tasks', { taskIds })).statusCode).toBe(200);
    }
    expect(await tasksFor(topic.id)).toMatchObject([{ text: suggested[0].text, owner: 'user', status: 'open' }]);
    expect(await tasksFor(other.id)).toEqual([]);

    const otherUrl = '/api/topics/' + other.id;
    await app.inject({ method: 'POST', url: otherUrl + '/archive' });
    expect((await app.inject({ method: 'DELETE', url: otherUrl })).statusCode).toBe(204);
    expect((await app.inject(runUrl)).json().result).toMatchObject({
      themes: 'Small repairs', friction: 'Measurements may be hard to find.', tasks: [suggested[0]],
    });
    expect((await post(app, runUrl + '/tasks', { taskIds: [result.tasks[1].id] })).statusCode).toBe(400);
  } finally {
    await app.close();
  }
});
