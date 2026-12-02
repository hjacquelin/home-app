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
  it('keeps API responses out of caches and limits browser writes to Home', async () => {
    const app = openApp(':memory:');
    const save = (site?: string) => app.inject({
      method: 'POST',
      url: '/api/captures',
      headers: site ? { 'sec-fetch-site': site } : undefined,
      payload: { requestId: randomUUID(), text: 'Check the garden gate' },
    });

    for (const site of ['cross-site', 'same-site']) {
      const blocked = await save(site);
      expect(blocked.statusCode).toBe(403);
      expect(blocked.headers['cache-control']).toBe('no-store');
    }

    const readLibrary = () => app.inject({ url: '/api/library', headers: { 'sec-fetch-site': 'cross-site' } });
    const library = await readLibrary();
    expect(library.statusCode).toBe(200);
    expect(library.headers['cache-control']).toBe('no-store');
    expect(library.json().captures).toEqual([]);

    expect((await save('same-origin')).statusCode).toBe(201);
    expect((await save()).statusCode).toBe(201);
    expect((await readLibrary()).json().captures).toHaveLength(2);
    expect((await app.inject('/missing-asset')).headers['cache-control']).toBeUndefined();
  });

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
    expect(changed.json()).toEqual({ message: 'This request already saved a different Capture.' });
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

    const reopened = await app.inject({
      method: 'POST', url: topicUrl + '/revisit', headers: { prefer: 'return=representation' },
    });
    expect(reopened.statusCode).toBe(200);
    expect(reopened.json().lastRevisitedAt).toBe('2026-11-25T14:00:00.000Z');
    expect((await app.inject(topicUrl)).json().lastRevisitedAt).toBe('2026-11-26T14:00:00.000Z');
  });

  it.each([{ headers: {} }, { headers: { prefer: 'return=representation' } }])('returns a useful error when revisiting a missing Topic ($headers)', async ({ headers }) => {
    const app = openApp(':memory:');
    const response = await app.inject({
      method: 'POST', url: '/api/topics/' + randomUUID() + '/revisit', headers,
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ message: 'Topic not found.' });
  });

  it('rejects empty names and leaves the Topic unchanged', async () => {
    const app = openApp(':memory:');
    const saved = await app.inject({
      method: 'POST', url: '/api/captures', payload: { text: 'Gate', requestId: randomUUID() },
    });
    const url = '/api/topics/' + saved.json().id;
    for (const payload of [undefined, { title: '' }, { title: '  ' }]) {
      const response = await app.inject({ method: 'PATCH', url, payload });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ message: 'Enter a Topic name.' });
    }
    expect((await app.inject(url)).json()).toEqual(saved.json());
  });
});

describe('Topic notes', () => {
  it('rejects invalid notes without changing the Thread', async () => {
    const app = openApp(':memory:');
    const capture = await app.inject({
      method: 'POST', url: '/api/captures', payload: { text: 'Gate', requestId: randomUUID() },
    });
    const topic = capture.json();
    const url = '/api/topics/' + topic.id;
    const valid = { kind: 'reflection', text: 'Check the hinge', requestId: randomUUID() };

    for (const [invalid, message] of [
      [{ ...valid, kind: 'task' }, 'Choose a Reflection or Takeaway.'],
      [{ ...valid, text: '  ' }, 'Enter some wording to save.'],
      [{ ...valid, requestId: 'invalid' }, 'Note request ID is invalid.'],
    ] as const) {
      const response = await app.inject({ method: 'POST', url: url + '/notes', payload: invalid });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ message });
    }
    expect((await app.inject(url)).json().thread).toEqual(topic.thread);
  });

  it.each(['reflection', 'takeaway'])('saves a %s verbatim and distinguishes retries from conflicts', async kind => {
    const app = openApp(':memory:');
    const capture = await app.inject({
      method: 'POST', url: '/api/captures', payload: { text: 'Gate', requestId: randomUUID() },
    });
    const url = '/api/topics/' + capture.json().id;
    const wording = '  Check the hinge.\nBring a ruler.  ';
    const requestId = randomUUID();
    const save = (text: string) => app.inject({
      method: 'POST', url: url + '/notes', payload: { kind, text, requestId },
    });

    const saved = await save(wording);
    expect(saved.statusCode).toBe(201);
    expect(saved.json().thread.at(-1)).toMatchObject({ kind, text: wording });
    const retry = await save(wording);
    expect(retry.statusCode).toBe(200);
    expect(retry.json().thread).toEqual(saved.json().thread);
    const conflict = await save('Replace the hinge');
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toEqual({ message: 'This request already saved a different note.' });
    expect((await app.inject(url)).json().thread).toEqual(saved.json().thread);
  });
});
