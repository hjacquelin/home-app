import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { expect, test } from 'vitest';
import type { Topic } from '../domain/workflow.ts';
import { createApp } from './app.ts';
import { FakePaseo } from './fake-paseo.ts';

async function save(app: FastifyInstance, text: string) {
  return (await app.inject({ method: 'POST', url: '/api/captures', payload: { text, requestId: randomUUID() } })).json<Topic>();
}

function thinkingUrl(topic: Topic) {
  return `/api/topics/${topic.id}/captures/${topic.captures[0].id}/thinking`;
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
      expect((await app.inject(topicUrl)).json<Topic>().thinking).toMatchObject([
        { status: 'awaiting-reply', result: null },
      ]);
    }
    result(paseo, { kind: 'question', text: 'What would you like to change about the hallway?' }, 'question');

    const reopened = (await app.inject(topicUrl)).json<Topic>();
    expect(reopened.thinking?.[0].result).toEqual({ kind: 'question', text: 'What would you like to change about the hallway?' });
    expect(reopened.thread.map(entry => entry.kind)).toEqual(['original-capture']);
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
        { sourceCaptureId: topic.captures[0].id, owner: 'user', status: 'open', text: 'List dark areas of the hallway.' },
      ]);
    }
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
    await app.inject({ method: 'POST', url: thinkingUrl(topic), payload: { requestId: randomUUID() } });
    const run = result(paseo, { kind: 'plan', text: 'Measure the hinge, then choose a matching replacement.' });
    const topicUrl = '/api/topics/' + topic.id;
    expect((await app.inject(topicUrl)).json<Topic>().thread).toHaveLength(1);
    const other = await save(app, 'A separate project.');
    expect((await app.inject({
      method: 'POST', url: decisionUrl(other, run.id), payload: { decision: 'accept' },
    })).statusCode).toBe(404);
    expect((await app.inject(topicUrl)).json<Topic>().thread).toHaveLength(1);

    await app.close();
    app = createApp({ databasePath });
    const approved = await app.inject({
      method: 'POST', url: decisionUrl(topic, run.id), payload: { decision: 'accept' },
    });
    expect(approved.statusCode).toBe(200);
    await app.close();
    app = createApp({ databasePath });
    expect((await app.inject(topicUrl)).json<Topic>().thread).toMatchObject([
      { kind: 'original-capture' },
      { kind: 'plan', text: 'Measure the hinge, then choose a matching replacement.', sourceCaptureId: topic.captures[0].id },
    ]);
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
    expect((await reopen()).thinking?.[0].result).toBeNull();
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
    await expect.poll(async () => (await app.inject(url)).json<Topic>().thinking?.[0].result).toEqual(plan);
    expect(paseo.launches).toHaveLength(1);
    expect((await app.inject({ method: 'DELETE', url })).statusCode).toBe(204);
  } finally {
    await app.close();
    rmSync(directory, { recursive: true });
  }
});
