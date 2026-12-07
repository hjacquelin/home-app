import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { expect, test } from 'vitest';
import type { ThinkingRun } from '../domain/thinking.ts';
import type { Topic } from '../domain/workflow.ts';
import { createApp } from './app.ts';
import { FakePaseo } from './fake-paseo.ts';

const singleRun = (topic: Topic): ThinkingRun => {
  const runs = topic.thread.filter((entry): entry is ThinkingRun => entry.kind === 'thinking-run');
  expect(runs).toHaveLength(1);
  return runs[0];
};

async function save(app: FastifyInstance, text: string) {
  return (await app.inject({ method: 'POST', url: '/api/captures', payload: { text, requestId: randomUUID() } })).json<Topic>();
}

function thinkingUrl(topic: Topic) {
  return `/api/topics/${topic.id}/thinking`;
}

function decisionUrl(topic: Topic, runId: string) {
  return `/api/topics/${topic.id}/thinking/${runId}/decision`;
}

function result(paseo: FakePaseo, fields: object, turnId = 'proposal') {
  const run = paseo.launches.at(-1)!;
  paseo.emit(run.agentId, {
    agentId: run.agentId, status: 'turn-ended', outcome: 'completed', turnId,
    finalMessage: JSON.stringify({ version: 1, runId: run.id, ...fields }),
  });
  return run;
}

test('thinking can start with a focused question and only shares explicitly selected Topics', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: process.cwd() } });
  try {
    const topic = await save(app, 'The hallway.');
    const included = await save(app, 'The entryway gets dark at night.');
    await save(app, 'Private unrelated idea.');
    expect(paseo.launches).toHaveLength(0);

    const payload = { includedTopicIds: [included.id], requestId: randomUUID() };
    const response = await app.inject({ method: 'POST', url: thinkingUrl(topic), payload });
    expect(response.statusCode).toBe(202);
    await app.inject({ method: 'POST', url: thinkingUrl(topic), payload });
    expect(paseo.launches).toHaveLength(1);
    const run = paseo.launches[0];
    expect(run.taskId).toBe(payload.requestId);
    expect(run.task).toBe('Think it through with AI');
    expect(run.context).toContain('The hallway.');
    expect(run.context).toContain('The entryway gets dark at night.');
    expect(run.context).not.toContain('Private unrelated idea.');
    const topicUrl = '/api/topics/' + topic.id;
    for (const finalMessage of [null, JSON.stringify({
      version: 1, runId: run.id, kind: 'plan', text: 'a'.repeat(24_000),
    })]) {
      paseo.emit(run.agentId, {
        agentId: run.agentId, status: 'turn-ended', outcome: 'completed', turnId: randomUUID(), finalMessage,
      });
      expect(singleRun((await app.inject(topicUrl)).json<Topic>())).toMatchObject({
        status: 'awaiting-reply', result: null,
      });
    }
    result(paseo, { kind: 'question', text: 'What would you like to change about the hallway?' }, 'question');

    const reopened = (await app.inject(topicUrl)).json<Topic>();
    expect(singleRun(reopened).result).toEqual({ kind: 'question', text: 'What would you like to change about the hallway?' });
    expect(reopened.thread.map(entry => entry.kind)).toEqual(['original-capture', 'thinking-run']);
    const decision = await app.inject({
      method: 'POST', url: decisionUrl(topic, run.id), payload: { decision: 'accept' },
    });
    expect(decision.statusCode).toBe(409);

    result(paseo, { kind: 'task', text: 'List dark areas of the hallway.', owner: 'user' });
    const url = decisionUrl(topic, run.id);
    for (let replay = 0; replay < 2; replay++) {
      const approved = await app.inject({ method: 'POST', url, payload: { decision: 'accept' } });
      expect(approved.statusCode).toBe(200);
      expect(approved.json<Topic>().thread.filter(entry => entry.kind === 'task')).toMatchObject([
        { owner: 'user', status: 'open', text: 'List dark areas of the hallway.' },
      ]);
    }
  } finally {
    await app.close();
  }
});

test('invalid Thinking results leave the Thread unchanged and cannot be accepted', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: process.cwd() } });
  try {
    const topic = await save(app, 'Choose a latch for the gate.');
    const url = '/api/topics/' + topic.id;
    const runId = randomUUID();
    expect((await app.inject({ method: 'POST', url: thinkingUrl(topic), payload: { requestId: runId } })).statusCode).toBe(202);
    const run = paseo.launches[0];
    const plan = { version: 1, runId, kind: 'plan', text: 'Measure the gap.' };
    const invalidMessages = [
      '{',
      'null',
      '42',
      JSON.stringify({ ...plan, version: 2 }),
      JSON.stringify({ ...plan, runId: randomUUID() }),
      JSON.stringify({ ...plan, text: 42 }),
      JSON.stringify({ ...plan, text: '   ' }),
      JSON.stringify({ ...plan, kind: 'reflection' }),
      JSON.stringify({ ...plan, kind: 'task', owner: 'someone else' }),
      JSON.stringify({ ...plan, kind: 'completion', taskId: 42 }),
      JSON.stringify({ ...plan, kind: 'completion', taskId: '' }),
    ];
    for (const finalMessage of invalidMessages) {
      paseo.emit(run.agentId, {
        agentId: run.agentId, status: 'turn-ended', outcome: 'completed', turnId: randomUUID(), finalMessage,
      });
      const reopened = (await app.inject(url)).json<Topic>();
      expect(singleRun(reopened), finalMessage).toMatchObject({ id: runId, status: 'awaiting-reply', result: null });
      expect(reopened.thread).toEqual([...topic.thread, expect.objectContaining({ kind: 'thinking-run', id: runId })]);
    }
    expect((await app.inject({
      method: 'POST', url: decisionUrl(topic, runId), payload: { decision: 'accept' },
    })).statusCode).toBe(409);

    const text = 'x'.repeat(24_000 - JSON.stringify({ ...plan, text: '' }).length);
    result(paseo, { kind: 'plan', text });
    const ready = singleRun((await app.inject(url)).json<Topic>());
    expect(ready.status).toBe('ready');
    expect(ready.result?.kind).toBe('plan');
    expect(ready.result?.text.length).toBe(text.length);
  } finally {
    await app.close();
  }
});

test('an accepted plan stays in the Thread after restart', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-thinking-'));
  const databasePath = join(directory, 'home.sqlite');
  const paseo = new FakePaseo();
  let app = createApp({ databasePath, ai: { paseo, repository: process.cwd() } });
  try {
    const topic = await save(app, 'Fix the gate before winter.');
    const topicUrl = '/api/topics/' + topic.id;
    const captureUrl = topicUrl + '/captures';
    const withRelated = (await app.inject({
      method: 'POST', url: captureUrl,
      payload: { text: 'The latch also sticks.', requestId: randomUUID() },
    })).json<Topic>();
    const relatedCapture = withRelated.captures[1];
    const withNote = (await app.inject({
      method: 'POST', url: topicUrl + '/notes',
      payload: { kind: 'reflection', text: 'The gate shifted in wet weather.', requestId: randomUUID() },
    })).json<Topic>();
    expect(withNote.thread).toContainEqual(expect.objectContaining({ kind: 'reflection', text: 'The gate shifted in wet weather.' }));
    const plan = { kind: 'plan', text: 'Measure the hinge, then choose a matching replacement.' };
    const requestId = randomUUID();
    const start = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });
    const launched = await start(thinkingUrl(topic), { requestId });
    expect(launched.statusCode).toBe(202);
    expect(singleRun(launched.json<Topic>())).toMatchObject({ id: requestId, captureId: null, status: 'running' });
    expect((await start(captureUrl + '/' + relatedCapture.id + '/thinking', { requestId })).statusCode).toBe(404);
    const run = result(paseo, plan);
    const other = await save(app, 'A separate project.');
    expect((await start(thinkingUrl(other), { requestId })).statusCode).toBe(409);
    expect((await start(thinkingUrl(topic), { requestId, includedTopicIds: [other.id] })).statusCode).toBe(409);
    expect((await app.inject({
      method: 'POST', url: decisionUrl(other, run.id), payload: { decision: 'accept' },
    })).statusCode).toBe(404);

    await app.close();
    app = createApp({ databasePath });
    const pending = (await app.inject(topicUrl)).json<Topic>();
    expect(pending.thread).toEqual([...withNote.thread, expect.objectContaining({ kind: 'thinking-run', id: run.id })]);
    expect(singleRun(pending)).toMatchObject({ id: run.id, captureId: null, status: 'ready', result: plan });
    const approved = await app.inject({
      method: 'POST', url: decisionUrl(topic, run.id), payload: { decision: 'accept' },
    });
    expect(approved.statusCode).toBe(200);
    await app.close();
    app = createApp({ databasePath });
    const reopened = (await app.inject(topicUrl)).json<Topic>();
    expect(reopened.captures).toEqual(withRelated.captures);
    expect(singleRun(reopened).session).toEqual(expect.any(Object));
    expect(reopened.thread).toMatchObject([
      ...withNote.thread,
      expect.objectContaining({ kind: 'thinking-run', id: run.id, decision: 'accept', result: plan, taskId: null }),
      { ...plan, sourceCaptureId: null },
    ]);
    expect((await app.inject({
      method: 'POST', url: decisionUrl(topic, run.id), payload: { decision: 'decline' },
    })).statusCode).toBe(409);
    expect((await app.inject({
      method: 'POST', url: decisionUrl(topic, run.id), payload: { decision: 'accept' },
    })).json<Topic>().thread).toEqual(reopened.thread);
  } finally {
    await app.close();
    rmSync(directory, { recursive: true });
  }
});

test('AI can suggest completion only for open user tasks in the current Topic and only acceptance completes them', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: process.cwd() } });
  try {
    const topic = await save(app, 'Check the paint samples.');
    const other = await save(app, 'Check the gate hardware.');
    async function addTask(topic: Topic, owner: 'ai' | 'user') {
      const response = await app.inject({
        method: 'POST', url: '/api/topics/' + topic.id + '/tasks',
        payload: { owner, text: 'Look at the results.', requestId: randomUUID() },
      });
      return response.json<Topic>().thread.at(-1)!.id;
    }
    const task = await addTask(topic, 'user');
    const aiTask = await addTask(topic, 'ai');
    const outside = await addTask(other, 'user');
    async function start() {
      await app.inject({ method: 'POST', url: thinkingUrl(topic), payload: { requestId: randomUUID(), includedTopicIds: [other.id] } });
    }
    async function reopen() {
      return (await app.inject('/api/topics/' + topic.id)).json<Topic>();
    }
    async function decide(runId: string, decision: 'accept' | 'decline') {
      return app.inject({ method: 'POST', url: decisionUrl(topic, runId), payload: { decision } });
    }

    await start();
    result(paseo, { kind: 'completion', taskId: outside, text: 'Outside Task done.' }, 'outside');
    result(paseo, { kind: 'completion', taskId: aiTask, text: 'AI Task done.' }, 'ai');
    expect(singleRun(await reopen()).result).toBeNull();
    const declined = result(paseo, { kind: 'completion', taskId: task, text: 'The samples look good.' });
    expect((await reopen()).thread.find(entry => entry.id === task)).toMatchObject({ status: 'open' });
    expect((await decide(declined.id, 'decline')).statusCode).toBe(200);
    expect((await decide(declined.id, 'accept')).statusCode).toBe(409);
    expect((await reopen()).thread.find(entry => entry.id === task)).toMatchObject({ status: 'open' });

    await start();
    expect(paseo.workspaces).toHaveLength(1);
    const accepted = result(paseo, { kind: 'completion', taskId: task, text: 'The samples look good.' });
    expect((await decide(accepted.id, 'accept')).statusCode).toBe(200);
    expect((await reopen()).thread.find(entry => entry.id === task)).toMatchObject({ status: 'done' });
    expect((await reopen()).thread.find(entry => entry.id === aiTask)).toMatchObject({ status: 'open' });
  } finally {
    await app.close();
  }
});

test('recovers a Thinking result that finished while Home was offline and the Topic was archived', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-thinking-recovery-'));
  const databasePath = join(directory, 'home.sqlite');
  const paseo = new FakePaseo();
  const options = { databasePath, ai: { paseo, repository: process.cwd() } };
  let app = createApp(options);
  try {
    const topic = await save(app, 'Fix the gate before winter.');
    const url = '/api/topics/' + topic.id;
    expect((await app.inject({ method: 'POST', url: thinkingUrl(topic), payload: { requestId: randomUUID() } })).statusCode).toBe(202);
    await app.inject({ method: 'POST', url: url + '/archive' });
    expect((await app.inject({ method: 'DELETE', url })).statusCode).toBe(409);
    await app.close();

    const plan = { kind: 'plan', text: 'Measure the hinge, then choose a matching replacement.' };
    result(paseo, plan);
    app = createApp(options);
    await expect.poll(async () => singleRun((await app.inject(url)).json<Topic>()).result).toEqual(plan);
    expect(paseo.launches).toHaveLength(1);
    expect((await app.inject({ method: 'DELETE', url })).statusCode).toBe(204);
  } finally {
    await app.close();
    rmSync(directory, { recursive: true });
  }
});

test('only a new completed turn from the Thinking agent can replace its question', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: process.cwd(), model: 'chosen-model' } });
  try {
    const topic = await save(app, 'Improve the hallway lighting.');
    const topicUrl = '/api/topics/' + topic.id;
    const response = await app.inject({ method: 'POST', url: thinkingUrl(topic), payload: { requestId: randomUUID() } });
    expect(response.statusCode).toBe(202);
    const [run] = paseo.launches;
    expect(run.model).toBe('chosen-model');
    const session = {
      nativeUrl: 'paseo://h/local%20pc/agent/' + run.agentId,
      browserUrl: 'https://app.paseo.sh/h/local%20pc/agent/' + run.agentId,
    };
    expect(singleRun(response.json<Topic>())).toMatchObject({ status: 'running', session, result: null });

    const question = { kind: 'question', text: 'Where is more light needed?' };
    const plan = { kind: 'plan', text: 'Add a lamp by the front door.' };
    const reopen = async () => (await app.inject(topicUrl)).json<Topic>();
    paseo.emit(run.agentId, { status: 'awaiting-permission' });
    expect(singleRun(await reopen())).toMatchObject({ status: 'awaiting-permission', result: null });
    paseo.emit(run.agentId, { status: 'turn-succeeded', agentId: run.agentId, turnId: 'question' });
    expect(singleRun(await reopen())).toMatchObject({ status: 'awaiting-permission', result: null });

    result(paseo, question, 'question');
    const waiting = singleRun(await reopen());
    expect(waiting).toMatchObject({ status: 'awaiting-reply', session, result: question });

    result(paseo, plan, 'question');
    expect(singleRun(await reopen())).toEqual(waiting);
    const ended = {
      status: 'turn-ended', agentId: run.agentId, turnId: 'answer', outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, runId: run.id, ...plan }),
    } as const;
    paseo.emit(run.agentId, { ...ended, agentId: randomUUID() });
    expect(singleRun(await reopen())).toEqual(waiting);
    paseo.emit(run.agentId, { ...ended, turnId: '' });
    expect(singleRun(await reopen())).toEqual(waiting);
    paseo.emit(run.agentId, { ...ended, outcome: 'canceled' });
    expect(singleRun(await reopen())).toMatchObject({ status: 'unfinished', result: question });

    paseo.emit(run.agentId, ended);
    const ready = await reopen();
    expect(singleRun(ready)).toMatchObject({ status: 'ready', session, result: plan });
    result(paseo, question, 'late-turn');
    expect(singleRun(await reopen())).toEqual(singleRun(ready));
    expect(ready.thread.map(entry => entry.kind)).toEqual(['original-capture', 'thinking-run']);
    expect(ready.thread).toMatchObject([...topic.thread, expect.objectContaining({ kind: 'thinking-run', id: run.id, result: plan })]);

    const decide = (decision: string) => app.inject({
      method: 'POST', url: decisionUrl(topic, run.id), payload: { decision },
    });
    expect((await decide('later')).statusCode).toBe(400);
    for (const decision of ['decline', 'decline']) {
      const declined = await decide(decision);
      expect(declined.statusCode).toBe(200);
      expect(singleRun(declined.json<Topic>()).session).toEqual(expect.any(Object));
      expect(declined.json<Topic>().thread).toEqual([...topic.thread, expect.objectContaining({ kind: 'thinking-run', id: run.id, decision: 'decline', result: plan })]);
    }
    expect((await decide('accept')).statusCode).toBe(409);
  } finally {
    await app.close();
  }
});

test('records each thinking run once in the Thread at its start time, including pending, failed, and reordered finishes', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-thinking-thread-'));
  const databasePath = join(directory, 'home.sqlite');
  const paseo = new FakePaseo();
  let app = createApp({ databasePath, ai: { paseo, repository: process.cwd() } });
  const thinkingRuns = (topic: Topic) => topic.thread.filter(entry => entry.kind === 'thinking-run');
  try {
    const topic = await save(app, 'The hallway gets dark at night.');
    const topicUrl = '/api/topics/' + topic.id;
    const start = async () => {
      const response = await app.inject({ method: 'POST', url: thinkingUrl(topic), payload: { requestId: randomUUID() } });
      expect(response.statusCode).toBe(202);
      return response.json<Topic>();
    };
    const started = await start();
    expect(started.thread.filter(entry => entry.kind === 'thinking-run')).toMatchObject([
      { status: 'running', result: null, decision: null },
    ]);

    const noted = (await app.inject({
      method: 'POST', url: topicUrl + '/notes',
      payload: { kind: 'reflection', text: 'It is darker near the window.', requestId: randomUUID() },
    })).json<Topic>();
    expect(noted.thread.map(entry => entry.kind)).toEqual(['original-capture', 'thinking-run', 'reflection']);

    await start();
    const [runA, runB] = paseo.launches;
    const finish = (launch: typeof runA, turnId: string, result: object) => paseo.emit(launch.agentId, {
      agentId: launch.agentId, status: 'turn-ended', outcome: 'completed', turnId,
      finalMessage: JSON.stringify({ version: 1, runId: launch.id, ...result }),
    });
    finish(runB, 'plan-turn', { kind: 'plan', text: 'Add a lamp near the window.' });
    finish(runA, 'question-turn', { kind: 'question', text: 'What would you like to change about the hallway?' });

    const failed = await start();
    expect(failed.thread.filter(entry => entry.kind === 'thinking-run')).toHaveLength(3);
    const runC = paseo.launches[2];
    paseo.emit(runC.agentId, { agentId: runC.agentId, status: 'turn-ended', outcome: 'failed', turnId: 'crash', finalMessage: null });

    const finished = (await app.inject(topicUrl)).json<Topic>();
    expect(finished.thread.map(entry => entry.kind))
      .toEqual(['original-capture', 'thinking-run', 'reflection', 'thinking-run', 'thinking-run']);
    const runs = thinkingRuns(finished);
    expect(runs.map(entry => entry.id)).toEqual([runA.id, runB.id, runC.id]);
    expect(runs[0]).toMatchObject({ status: 'awaiting-reply', result: { kind: 'question', text: 'What would you like to change about the hallway?' } });
    expect(runs[1]).toMatchObject({ status: 'ready', result: { kind: 'plan', text: 'Add a lamp near the window.' } });
    expect(runs[2]).toMatchObject({ status: 'unfinished', result: null });

    await app.close();
    app = createApp({ databasePath });
    const reopened = (await app.inject(topicUrl)).json<Topic>();
    const reopenedRuns = thinkingRuns(reopened);
    expect(reopenedRuns.map(entry => entry.id)).toEqual([runA.id, runB.id, runC.id]);
    expect(reopenedRuns[1]).toMatchObject({ result: { kind: 'plan', text: 'Add a lamp near the window.' } });
    expect(reopened.thread.map(entry => entry.kind))
      .toEqual(['original-capture', 'thinking-run', 'reflection', 'thinking-run', 'thinking-run']);
  } finally {
    await app.close();
    rmSync(directory, { recursive: true });
  }
});

test('later thinking runs receive completed reports from the launching and selected Topics with approval state', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: process.cwd() } });
  try {
    const named = async (text: string, title: string) => {
      const created = await save(app, text);
      await app.inject({ method: 'PATCH', url: '/api/topics/' + created.id, payload: { title } });
      return { ...created, title };
    };
    const topic = await named('The hallway feels cramped.', 'Hallway lighting');
    const selected = await named('Use the brass hinge.', 'Brass hinge');
    const unselected = await save(app, 'An unrelated Capture.');
    const start = (target: Topic, includedTopicIds: string[] = []) => app.inject({
      method: 'POST', url: thinkingUrl(target), payload: { requestId: randomUUID(), includedTopicIds },
    });
    const finish = (launch: typeof paseo.launches[number], turnId: string, result: object) => paseo.emit(launch.agentId, {
      agentId: launch.agentId, status: 'turn-ended', outcome: 'completed', turnId,
      finalMessage: JSON.stringify({ version: 1, runId: launch.id, ...result }),
    });

    // The launching Topic gains an approved plan report and a failed run with no report.
    await start(topic);
    finish(paseo.launches[0], 'plan-turn', { kind: 'plan', text: 'Add a lamp near the window.' });
    expect((await app.inject({
      method: 'POST', url: decisionUrl(topic, paseo.launches[0].id), payload: { decision: 'accept' },
    })).statusCode).toBe(200);
    await start(topic);
    paseo.emit(paseo.launches[1].agentId, {
      agentId: paseo.launches[1].agentId, status: 'turn-ended', outcome: 'failed', turnId: 'crash', finalMessage: null,
    });

    // The selected Topic gains a completed report whose proposal is still pending.
    await start(selected);
    finish(paseo.launches[2], 'selected-plan', { kind: 'plan', text: 'Measure before replacing.' });
    // The unselected Topic keeps its own completed report out of the new context.
    await start(unselected);
    finish(paseo.launches[3], 'unselected-plan', { kind: 'plan', text: 'Unrelated report.' });

    await start(topic, [selected.id]);
    const context = JSON.parse(paseo.launches[4].context) as {
      priorReports: { topicId: string; topicTitle: string | null; owner: string; kind: string; text: string; proposal: string | null }[];
    };
    expect(context.priorReports).toEqual([
      { topicId: topic.id, topicTitle: 'Hallway lighting', owner: 'ai', kind: 'plan', text: 'Add a lamp near the window.', proposal: 'approved' },
      { topicId: selected.id, topicTitle: 'Brass hinge', owner: 'ai', kind: 'plan', text: 'Measure before replacing.', proposal: 'pending' },
    ]);
    expect(paseo.launches[4].context).not.toContain('Unrelated report.');

    // Approving the selected Topic's proposal changes the state carried into the next launch.
    expect((await app.inject({
      method: 'POST', url: decisionUrl(selected, paseo.launches[2].id), payload: { decision: 'accept' },
    })).statusCode).toBe(200);
    await start(topic, [selected.id]);
    const afterApproval = JSON.parse(paseo.launches[5].context) as { priorReports: { text: string; proposal: string | null }[] };
    expect(afterApproval.priorReports.map(report => report.proposal)).toEqual(['approved', 'approved']);
  } finally {
    await app.close();
  }
});

test('carries declined proposals and undecided completion reports into the next context', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: process.cwd() } });
  try {
    const topic = await save(app, 'The hallway feels cramped.');
    const start = () => app.inject({ method: 'POST', url: thinkingUrl(topic), payload: { requestId: randomUUID() } });
    const finish = (launchIndex: number, turnId: string, result: object) => paseo.emit(paseo.launches[launchIndex].agentId, {
      agentId: paseo.launches[launchIndex].agentId, status: 'turn-ended', outcome: 'completed', turnId,
      finalMessage: JSON.stringify({ version: 1, runId: paseo.launches[launchIndex].id, ...result }),
    });

    await start();
    finish(0, 'plan', { kind: 'plan', text: 'Add a lamp near the window.' });
    expect((await app.inject({
      method: 'POST', url: decisionUrl(topic, paseo.launches[0].id), payload: { decision: 'decline' },
    })).statusCode).toBe(200);

    // A completion proposal that is still undecided carries a pending approval state.
    const task = (await app.inject({
      method: 'POST', url: '/api/topics/' + topic.id + '/tasks',
      payload: { owner: 'user', text: 'Look at the results.', requestId: randomUUID() },
    })).json<Topic>().thread.at(-1)!.id;
    await start();
    finish(1, 'completion', { kind: 'completion', taskId: task, text: 'The samples look good.' });

    await start();
    const context = JSON.parse(paseo.launches[2].context) as {
      priorReports: { topicId: string; topicTitle: string | null; owner: string; kind: string; text: string; proposal: string }[];
    };
    expect(context.priorReports).toEqual([
      { topicId: topic.id, topicTitle: null, owner: 'ai', kind: 'plan', text: 'Add a lamp near the window.', proposal: 'declined' },
      { topicId: topic.id, topicTitle: null, owner: 'ai', kind: 'completion', text: 'The samples look good.', proposal: 'pending' },
    ]);
  } finally {
    await app.close();
  }
});

test('rejects invalid Thinking requests without opening a session', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: process.cwd() } });
  try {
    const topic = await save(app, 'Organize the workshop.');
    const other = await save(app, 'An unrelated Capture.');
    const requestId = randomUUID();
    const url = thinkingUrl(topic);
    const start = (payload: object, target = url) => app.inject({ method: 'POST', url: target, payload });
    for (const payload of [
      { requestId: 'invalid' },
      { requestId, includedTopicIds: other.id },
      { requestId, includedTopicIds: ['invalid'] },
    ]) {
      expect((await start(payload)).statusCode).toBe(400);
    }
    const missingTopic = await start({ requestId }, '/api/topics/' + randomUUID() + '/thinking');
    expect(missingTopic.statusCode).toBe(404);
    expect(missingTopic.json()).toEqual({ message: 'Topic not found.' });
    const foreignCapture = '/api/topics/' + topic.id + '/captures/' + other.captures[0].id + '/thinking';
    expect((await start({ requestId }, foreignCapture)).statusCode).toBe(404);
    expect((await start({ requestId, includedTopicIds: [randomUUID()] })).statusCode).toBe(404);
    expect(paseo.launches).toHaveLength(0);
    expect(paseo.workspaces).toHaveLength(0);
    expect((await app.inject('/api/topics/' + topic.id)).json<Topic>()
      .thread.filter(entry => entry.kind === 'thinking-run')).toEqual([]);
  } finally {
    await app.close();
  }
});


test('migrates existing Capture thinking sessions and retains their conversation', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-thinking-migration-'));
  const databasePath = join(directory, 'home.sqlite');
  const paseo = new FakePaseo();
  let app = createApp({ databasePath, ai: { paseo, repository: process.cwd() } });
  try {
    const topic = await save(app, 'A previous conversation');
    const requestId = randomUUID();
    await app.inject({ method: 'POST', url: thinkingUrl(topic), payload: { requestId } });
    result(paseo, { kind: 'question', text: 'What next?' });
    await app.close();
    const db = new DatabaseSync(databasePath);
    db.prepare('UPDATE thinking_sessions SET capture_id = ? WHERE id = ?').run(topic.captures[0].id, requestId);
    db.exec(`
      CREATE TEMP TABLE saved_turns AS SELECT * FROM thinking_turns;
      DROP TABLE thinking_turns;
      ALTER TABLE thinking_sessions RENAME TO new_sessions;
      CREATE TABLE thinking_sessions (
        id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES ai_workspaces(topic_id),
        capture_id TEXT NOT NULL REFERENCES captures(id), included_topic_ids TEXT NOT NULL, context TEXT NOT NULL,
        agent_id TEXT NOT NULL UNIQUE, model TEXT, host_id TEXT,
        session_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (session_confirmed IN (0, 1)),
        status TEXT NOT NULL, result TEXT, decision TEXT CHECK (decision IN ('accept', 'decline')),
        decided_at TEXT, task_id TEXT UNIQUE REFERENCES tasks(id)
      ) STRICT;
      INSERT INTO thinking_sessions (
        id, topic_id, capture_id, included_topic_ids, context, agent_id, model, host_id,
        session_confirmed, status, result, decision, decided_at, task_id
      ) SELECT
        id, topic_id, capture_id, included_topic_ids, context, agent_id, model, host_id,
        session_confirmed, status, result, decision, decided_at, task_id
      FROM new_sessions;
      DROP TABLE new_sessions;
      CREATE INDEX thinking_by_topic ON thinking_sessions(topic_id);
      CREATE TABLE thinking_turns (session_id TEXT NOT NULL REFERENCES thinking_sessions(id), turn_id TEXT NOT NULL,
        PRIMARY KEY (session_id, turn_id)) STRICT;
      INSERT INTO thinking_turns SELECT * FROM saved_turns;
      DROP TABLE saved_turns;
    `);
    db.close();
    app = createApp({ databasePath, ai: { paseo, repository: process.cwd() } });
    const reopened = (await app.inject('/api/topics/' + topic.id)).json<Topic>();
    const run = reopened.thread.find(entry => entry.kind === 'thinking-run');
    expect(run).toMatchObject({ id: requestId, captureId: topic.captures[0].id, result: { text: 'What next?' } });
    // Recovered legacy runs kept no start time: they stay undated and lead the Thread
    // under the "Earlier runs" grouping instead of inventing a timestamp.
    expect(run?.createdAt).toBeNull();
    expect(reopened.thread[0]).toBe(run);
    expect((await app.inject({ method: 'POST', url: '/api/topics/' + topic.id + '/thinking', payload: { requestId: randomUUID() } })).statusCode).toBe(202);
  } finally {
    await app.close();
    rmSync(directory, { recursive: true });
  }
});

test('groups legacy runs without start times ahead of dated entries and keeps recorded order', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-thinking-legacy-order-'));
  const databasePath = join(directory, 'home.sqlite');
  const paseo = new FakePaseo();
  let app = createApp({ databasePath, ai: { paseo, repository: process.cwd() } });
  try {
    const topic = await save(app, 'A hallway conversation');
    const first = randomUUID();
    const second = randomUUID();
    await app.inject({ method: 'POST', url: thinkingUrl(topic), payload: { requestId: first } });
    result(paseo, { kind: 'question', text: 'First?' });
    await app.inject({ method: 'POST', url: thinkingUrl(topic), payload: { requestId: second } });
    result(paseo, { kind: 'question', text: 'Second?' });
    await app.close();
    // Simulate a pre-upgrade database: the created_at column does not exist yet.
    const db = new DatabaseSync(databasePath);
    db.exec('ALTER TABLE thinking_sessions DROP COLUMN created_at');
    db.close();
    app = createApp({ databasePath, ai: { paseo, repository: process.cwd() } });
    const reopened = (await app.inject('/api/topics/' + topic.id)).json<Topic>();
    const legacy = reopened.thread.filter(entry => entry.kind === 'thinking-run');
    expect(legacy.map(entry => entry.id)).toEqual([first, second]);
    expect(legacy.map(entry => entry.createdAt)).toEqual([null, null]);
    // Undated runs lead the Thread in recorded order; dated entries follow chronologically.
    expect(reopened.thread[0]).toBe(legacy[0]);
    expect(reopened.thread[1]).toBe(legacy[1]);
    const capture = reopened.thread.find(entry => entry.kind === 'original-capture');
    expect(capture).toBeDefined();
    expect(reopened.thread.indexOf(capture!)).toBe(2);
    // A run started after the upgrade carries its real start time and sorts after them.
    const third = randomUUID();
    expect((await app.inject({ method: 'POST', url: thinkingUrl(topic), payload: { requestId: third } })).statusCode).toBe(202);
    const after = (await app.inject('/api/topics/' + topic.id)).json<Topic>();
    const runs = after.thread.filter(entry => entry.kind === 'thinking-run');
    expect(runs).toHaveLength(3);
    const newRun = runs.find(entry => entry.id === third);
    expect(typeof newRun?.createdAt).toBe('string');
    expect(after.thread.indexOf(newRun!)).toBeGreaterThan(reopened.thread.indexOf(capture!));
    // Each legacy report stays visible exactly once.
    expect(runs.filter(entry => entry.id === first || entry.id === second)).toHaveLength(2);
  } finally {
    await app.close();
    rmSync(directory, { recursive: true });
  }
});

test('omits Paseo session links for unconfirmed or hostless thinking runs', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-thinking-session-'));
  const databasePath = join(directory, 'home.sqlite');
  const paseo = new FakePaseo();
  const app = createApp({ databasePath, ai: { paseo, repository: process.cwd() } });
  try {
    const topic = await save(app, 'The hallway feels cramped.');
    const requestId = randomUUID();
    await app.inject({ method: 'POST', url: thinkingUrl(topic), payload: { requestId } });
    result(paseo, { kind: 'question', text: 'What next?' });
    const threadRun = async () => {
      const reopened = (await app.inject('/api/topics/' + topic.id)).json<Topic>();
      return reopened.thread.find(entry => entry.kind === 'thinking-run') as { session: unknown } | undefined;
    };
    expect((await threadRun())?.session).not.toBeNull();
    const db = new DatabaseSync(databasePath);
    try {
      db.prepare('UPDATE thinking_sessions SET session_confirmed = 0 WHERE id = ?').run(requestId);
      expect((await threadRun())?.session).toBeNull();
      db.prepare('UPDATE thinking_sessions SET host_id = NULL, session_confirmed = 1 WHERE id = ?').run(requestId);
      expect((await threadRun())?.session).toBeNull();
    } finally {
      db.close();
    }
  } finally {
    await app.close();
    rmSync(directory, { recursive: true });
  }
});
