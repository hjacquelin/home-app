import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import type { Topic } from '../domain/workflow.ts';
import { createApp } from './app.ts';

it('persists the single Active Topic in SQLite and clears only the chosen Topic', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-focus-'));
  const databasePath = join(directory, 'home.sqlite');
  let app = createApp({ databasePath });

  async function capture(text: string) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/captures',
      payload: { text, requestId: randomUUID() },
    });
    expect(response.statusCode).toBe(201);
    return response.json<{ id: string }>().id;
  }

  function activeTopic(id: string, method: 'PUT' | 'DELETE') {
    return app.inject({ method, url: '/api/topics/' + id + '/active' });
  }

  try {
    const gate = await capture('Check how the gate fits after rain.');
    const path = await capture('Look at the puddle by the steps.');
    expect((await activeTopic(gate, 'PUT')).json()).toEqual({ activeTopicId: gate });
    expect((await activeTopic(path, 'PUT')).json()).toEqual({ activeTopicId: path });
    expect((await activeTopic(randomUUID(), 'PUT')).statusCode).toBe(404);

    await app.close();
    app = createApp({ databasePath });
    expect((await app.inject('/api/focus')).json()).toEqual({
      activeTopic: { id: path, title: 'Look at the puddle by the steps.', nextTask: null },
      unfinishedWork: [],
    });
    expect((await activeTopic(gate, 'DELETE')).json()).toEqual({ activeTopicId: path });
    expect((await activeTopic(path, 'DELETE')).json()).toEqual({ activeTopicId: null });

    await app.close();
    app = createApp({ databasePath });
    expect((await app.inject('/api/active-topic')).json()).toEqual({ activeTopicId: null });
  } finally {
    await app.close();
    rmSync(directory, { recursive: true });
  }
});

it('restores ordered unfinished work after reopening and promotes the next open task', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-focus-work-'));
  const databasePath = join(directory, 'home.sqlite');
  let date = '2026-04-02T12:00:00.000Z';
  const options = { databasePath, now: () => new Date(date) };
  let app = createApp(options);

  async function capture(text: string) {
    const response = await app.inject({
      method: 'POST', url: '/api/captures', payload: { text, requestId: randomUUID() },
    });
    expect(response.statusCode).toBe(201);
    return response.json<Topic>().id;
  }

  async function task(topicId: string, text: string) {
    const response = await app.inject({
      method: 'POST', url: '/api/topics/' + topicId + '/tasks',
      payload: { owner: 'user', text, requestId: randomUUID() },
    });
    expect(response.statusCode).toBe(201);
    const entry = response.json<Topic>().thread.find(entry => entry.kind === 'task' && entry.text === text);
    expect(entry).toBeDefined();
    return { id: entry!.id, text };
  }

  try {
    const active = { id: await capture('Fix the gate'), title: 'Fix the gate' };
    const other = { id: await capture('Clear the path'), title: 'Clear the path' };
    const first = await task(active.id, 'Measure the gap');
    const second = await task(active.id, 'Adjust the hinge');
    const third = await task(other.id, 'Sweep the steps');
    expect((await app.inject({ method: 'PUT', url: '/api/topics/' + active.id + '/active' })).statusCode).toBe(200);

    await app.close();
    app = createApp(options);
    expect((await app.inject('/api/focus')).json()).toEqual({
      activeTopic: { ...active, nextTask: first },
      unfinishedWork: [{ topic: other, tasks: [third] }, { topic: active, tasks: [second] }],
    });

    date = '2026-04-03T12:00:00.000Z';
    const completeUrl = '/api/topics/' + active.id + '/tasks/' + first.id + '/complete';
    expect((await app.inject({ method: 'POST', url: completeUrl })).statusCode).toBe(200);
    date = '2026-04-04T12:00:00.000Z';
    const replay = await app.inject({ method: 'POST', url: completeUrl });
    expect(replay.statusCode).toBe(200);
    expect(replay.json<Topic>().thread.find(entry => entry.id === first.id)).toMatchObject({
      status: 'done', completedAt: '2026-04-03T12:00:00.000Z',
    });
    expect((await app.inject('/api/focus')).json()).toEqual({
      activeTopic: { ...active, nextTask: second },
      unfinishedWork: [{ topic: other, tasks: [third] }],
    });
  } finally {
    await app.close();
    rmSync(directory, { recursive: true });
  }
});
