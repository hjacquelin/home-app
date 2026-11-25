import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createApp } from './app.ts';

const temporaryDirectories: string[] = [];
const apps: FastifyInstance[] = [];

function openApp(databasePath: string, now = () => new Date()) {
  const app = createApp({ databasePath, now });
  apps.push(app);
  return app;
}

afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true });
  }
});

describe('Capture inbox', () => {
  it('saves a fragment, returns its Topic, and reopens it under Library after a restart', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'home-capture-'));
    temporaryDirectories.push(directory);
    const databasePath = join(directory, 'home.sqlite');
    const original = '  Hill after the rain?\nlook again  ';
    const first = openApp(databasePath);

    const saved = await first.inject({
      method: 'POST',
      url: '/api/captures',
      payload: { requestId: randomUUID(), text: original },
    });
    expect(saved.statusCode).toBe(201);
    const topic = saved.json();
    expect(topic.captures).toEqual([expect.objectContaining({ text: original })]);

    await first.close();
    apps.pop();
    const reopened = openApp(databasePath);
    const library = await reopened.inject('/api/library');
    expect(library.json()).toEqual({
      initiatives: [],
      captures: [expect.objectContaining({ topicId: topic.id, preview: original })],
    });
    expect((await reopened.inject('/api/topics/' + topic.id)).json()).toEqual(topic);
  });

  it('retries a Capture without duplicating it or replacing its wording', async () => {
    const app = openApp(':memory:');
    const requestId = randomUUID();
    const save = (text: string) => app.inject({
      method: 'POST',
      url: '/api/captures',
      payload: { requestId, text },
    });

    const original = await save('blue gate');
    const retry = await save('blue gate');
    expect(retry.statusCode).toBe(200);
    expect(retry.json()).toEqual(original.json());

    const changed = await save('green gate');
    expect(changed.statusCode).toBe(409);
    expect((await app.inject('/api/library')).json().captures)
      .toEqual([expect.objectContaining({ preview: 'blue gate' })]);
  });

  it('records a deliberate Topic revisit and leaves the time alone during ordinary reads', async () => {
    let now = new Date('2026-11-20T14:00:00.000Z');
    const app = openApp(':memory:', () => now);

    const saved = await app.inject({
      method: 'POST',
      url: '/api/captures',
      payload: { requestId: randomUUID(), text: 'check the gate' },
    });
    const topicUrl = '/api/topics/' + saved.json().id;
    expect((await app.inject(topicUrl)).json().lastRevisitedAt).toBeNull();

    now = new Date('2026-11-25T14:00:00.000Z');
    expect((await app.inject({ method: 'POST', url: topicUrl + '/revisit' })).statusCode).toBe(204);
    now = new Date('2026-11-26T14:00:00.000Z');
    expect((await app.inject(topicUrl)).json().lastRevisitedAt).toBe('2026-11-25T14:00:00.000Z');

    const unknownUrl = '/api/topics/' + randomUUID() + '/revisit';
    expect((await app.inject({ method: 'POST', url: unknownUrl })).statusCode).toBe(404);
  });
});
