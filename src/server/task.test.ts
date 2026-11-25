import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { expect, it } from 'vitest';
import { createApp } from './app.ts';

async function createTopic(app: FastifyInstance, text: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/captures',
    payload: { text, requestId: randomUUID() },
  });
  expect(response.statusCode).toBe(201);
  return '/api/topics/' + response.json().id;
}

it('adds user-owned and AI-owned tasks that reopen as open in their Thread', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-task-'));
  const databasePath = join(directory, 'home.sqlite');
  let app = createApp({ databasePath });
  try {
    const topicUrl = await createTopic(app, 'Work on the gate');
    for (const payload of [
      { text: 'Measure the hinge', owner: 'user' },
      { text: 'Compare replacement hinges', owner: 'ai' },
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: topicUrl + '/tasks',
        payload: { ...payload, requestId: randomUUID() },
      });
      expect(response.statusCode).toBe(201);
    }

    await app.close();
    app = createApp({ databasePath });
    const topic = (await app.inject(topicUrl)).json();
    expect(topic.thread).toMatchObject([
      { kind: 'original-capture', text: 'Work on the gate' },
      { kind: 'task', text: 'Measure the hinge', owner: 'user', status: 'open', completedAt: null },
      { kind: 'task', text: 'Compare replacement hinges', owner: 'ai', status: 'open', completedAt: null },
    ]);
    expect(topic.captures).toMatchObject([{ text: 'Work on the gate' }]);
  } finally {
    await app.close();
    rmSync(directory, { recursive: true });
  }
});

it('manually completes either owner’s task once and only from its own Topic', async () => {
  let now = new Date('2026-11-25T10:00:00.000Z');
  const app = createApp({ databasePath: ':memory:', now: () => now });
  try {
    const topicUrl = await createTopic(app, 'Work on the gate');
    const otherTopicUrl = await createTopic(app, 'Work on the path');
    const tasks = [];
    for (const owner of ['user', 'ai']) {
      const response = await app.inject({
        method: 'POST',
        url: topicUrl + '/tasks',
        payload: { text: 'Check gate hardware', owner, requestId: randomUUID() },
      });
      expect(response.statusCode).toBe(201);
      tasks.push(response.json().thread.at(-1));
    }

    const complete = (url: string, taskId: string) => app.inject({
      method: 'POST',
      url: url + '/tasks/' + taskId + '/complete',
    });
    expect((await complete(otherTopicUrl, tasks[1].id)).statusCode).toBe(404);
    expect((await app.inject(topicUrl)).json().thread.slice(1)).toEqual(tasks);
    now = new Date('2026-11-25T11:00:00.000Z');
    for (const task of tasks) {
      const completed = await complete(topicUrl, task.id);
      expect(completed.statusCode).toBe(200);
      expect(completed.json().thread.find((entry: { id: string }) => entry.id === task.id)).toMatchObject({
        owner: task.owner,
        status: 'done',
        completedAt: '2026-11-25T11:00:00.000Z',
      });
    }

    now = new Date('2026-11-25T12:00:00.000Z');
    expect((await complete(topicUrl, tasks[1].id)).statusCode).toBe(200);
    expect((await app.inject(topicUrl)).json().thread.slice(1)).toMatchObject([
      { owner: 'user', status: 'done', completedAt: '2026-11-25T11:00:00.000Z' },
      { owner: 'ai', status: 'done', completedAt: '2026-11-25T11:00:00.000Z' },
    ]);
  } finally {
    await app.close();
  }
});
