import { randomUUID } from 'node:crypto';
import { setImmediate, setTimeout } from 'node:timers/promises';
import type { InjectOptions } from 'fastify';
import { afterEach, expect, test, vi } from 'vitest';
import { createApp } from './app.ts';
import { FakePaseo } from './fake-paseo.ts';

function openApp(options: Omit<Parameters<typeof createApp>[0], 'databasePath'> = {}) {
  const app = createApp({ ...options, databasePath: ':memory:' });
  apps.add(app);
  return app;
}

const apps = new Set<ReturnType<typeof createApp>>();

function inject(app: ReturnType<typeof createApp>, request: string | InjectOptions) {
  const options = typeof request === 'string' ? { url: request } : request;
  const deadline = new AbortController();
  const response = app.inject(options);
  const timeout = setTimeout(1_000, undefined, { signal: deadline.signal }).then(() => {
    throw new Error(`No response from ${options.method ?? 'GET'} ${options.url}`);
  });
  return Promise.race([response, timeout]).finally(() => deadline.abort());
}

afterEach(async () => {
  try {
    for (const app of apps) await app.close();
  } finally {
    apps.clear();
    vi.useRealTimers();
  }
});

async function saveTopic(app: ReturnType<typeof createApp>) {
  const response = await inject(app, {
    method: 'POST', url: '/api/captures', payload: { text: 'Replace the garden gate', requestId: randomUUID() },
  });
  expect(response.statusCode).toBe(201);
  return '/api/topics/' + response.json().id;
}

test('protects API writes and sends no-store on successful and rejected API requests', async () => {
  const app = openApp();
  const blocked = await inject(app, {
    method: 'POST', url: '/api/captures', headers: { 'sec-fetch-site': 'cross-site' },
    payload: { text: 'Unexpected write', requestId: randomUUID() },
  });
  expect(blocked.statusCode).toBe(403);
  expect(blocked.json()).toEqual({ message: 'Open Home to make changes.' });
  expect(blocked.headers['cache-control']).toBe('no-store');

  const library = await inject(app, { url: '/api/library', headers: { 'sec-fetch-site': 'cross-site' } });
  expect(library.statusCode).toBe(200);
  expect(library.headers['cache-control']).toBe('no-store');
  expect(library.json().captures).toEqual([]);

  const page = await inject(app, '/missing-page');
  expect(page.headers['cache-control']).toBeUndefined();
});

test('rejects a missing Capture body and requires an entire UUID for its request ID', async () => {
  const app = openApp();
  const missing = await inject(app, { method: 'POST', url: '/api/captures' });
  expect(missing.statusCode).toBe(400);
  expect(missing.json()).toEqual({ message: 'Enter a thought to save.' });

  const uuid = randomUUID();
  for (const requestId of ['prefix-' + uuid, uuid + '-suffix']) {
    const invalid = await inject(app, {
      method: 'POST', url: '/api/captures', payload: { text: 'Keep my wording', requestId },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({ message: 'Capture request ID is invalid.' });
  }
  expect((await inject(app, '/api/library')).json().captures).toEqual([]);
});

test('returns a related Capture once and rejects reuse of its request ID with different wording', async () => {
  const app = openApp();
  const topic = await saveTopic(app);
  const requestId = randomUUID();
  const save = (text: string) => inject(app, {
    method: 'POST', url: topic + '/captures', payload: { text, requestId },
  });
  const first = await save('Measure the opening');
  expect(first.statusCode).toBe(201);
  expect(first.json().captures.map(({ text }: { text: string }) => text))
    .toEqual(['Replace the garden gate', 'Measure the opening']);
  const retry = await save('Measure the opening');
  expect(retry.statusCode).toBe(200);
  expect(retry.json()).toEqual(first.json());
  const conflict = await save('Measure the hinges');
  expect(conflict.statusCode).toBe(409);
  expect(conflict.json()).toEqual({ message: 'This request already saved a different Capture.' });
});

test('records both revisit response modes and reports a missing Topic in either mode', async () => {
  let now = new Date('2026-11-25T14:00:00Z');
  const app = openApp({ now: () => now });
  const topic = await saveTopic(app);
  const mark = (url: string, prefer?: string) => inject(app, {
    method: 'POST', url: url + '/revisit', headers: prefer ? { prefer } : {},
  });

  const empty = await mark(topic);
  expect(empty.statusCode).toBe(204);
  expect(empty.body).toBe('');
  expect((await inject(app, topic)).json().lastRevisitedAt).toBe(now.toISOString());

  const previousVisit = now.toISOString();
  now = new Date('2026-11-26T14:00:00Z');
  const represented = await mark(topic, 'return=representation');
  expect(represented.statusCode).toBe(200);
  expect(represented.json()).toMatchObject({ lastRevisitedAt: previousVisit });
  expect((await inject(app, topic)).json().lastRevisitedAt).toBe(now.toISOString());
  for (const prefer of [undefined, 'return=representation']) {
    const missing = await mark('/api/topics/missing', prefer);
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ message: 'Topic not found.' });
  }
});

test('returns explicit missing-Topic errors from read and lifecycle routes', async () => {
  const app = openApp();
  const url = '/api/topics/missing';
  const responses = [
    await inject(app, url),
    await inject(app, { method: 'POST', url: url + '/archive' }),
    await inject(app, { method: 'POST', url: url + '/restore' }),
    await inject(app, { method: 'DELETE', url }),
  ];
  for (const response of responses) {
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ message: 'Topic not found.' });
  }
  expect((await inject(app, '/api/library/archived')).json()).toEqual([]);
});

test.each([
  ['notes', { kind: 'reflection' }, { kind: 'takeaway' }, 'Note'],
  ['tasks', { owner: 'user' }, { owner: 'ai' }, 'Task'],
] as const)('validates, saves, and deduplicates entries on the %s route', async (route, fields, conflictingFields, label) => {
  const app = openApp();
  const topic = await saveTopic(app);
  const url = topic + '/' + route;
  const requestId = randomUUID();
  const text = 'Check whether the hinges are reusable';
  const missing = await inject(app, { method: 'POST', url });
  expect(missing.statusCode).toBe(400);
  const blank = await inject(app, {
    method: 'POST', url, payload: { ...fields, text: '  ', requestId },
  });
  expect(blank.statusCode).toBe(400);
  expect(blank.json()).toEqual({ message: route === 'notes' ? 'Enter some wording to save.' : 'Enter a task to save.' });
  const invalidField = await inject(app, { method: 'POST', url, payload: { text, requestId } });
  expect(invalidField.statusCode).toBe(400);
  expect(invalidField.json()).toEqual({ message: route === 'notes' ? 'Choose a Reflection or Takeaway.' : 'Choose a task owner.' });
  const invalid = await inject(app, { method: 'POST', url, payload: { ...fields, text, requestId: 12 } });
  expect(invalid.statusCode).toBe(400);
  expect(invalid.json()).toEqual({ message: label + ' request ID is invalid.' });

  const payload = { ...fields, text, requestId };
  const saved = await inject(app, { method: 'POST', url, payload });
  expect(saved.statusCode).toBe(201);
  expect(saved.json().thread.at(-1)).toMatchObject({ ...fields, text });
  const retry = await inject(app, { method: 'POST', url, payload });
  expect(retry.statusCode).toBe(200);
  expect(retry.json().thread).toEqual(saved.json().thread);
  const conflict = await inject(app, { method: 'POST', url, payload: { ...payload, ...conflictingFields } });
  expect(conflict.statusCode).toBe(409);
  expect(conflict.json()).toEqual({ message: 'This request already saved a different ' + label.toLowerCase() + '.' });
  expect((await inject(app, topic)).json().thread).toEqual(saved.json().thread);
});

test('drains an in-flight reminder before closing the Paseo connection', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const paseo = new FakePaseo();
  const closePaseo = vi.spyOn(paseo, 'close');
  const delivery = Promise.withResolvers<void>();
  const send = vi.fn(() => delivery.promise);
  let now = new Date('2026-11-01T14:00:00Z');
  const app = openApp({ now: () => now, ai: { paseo, repository: 'C:/Home' }, reminders: { publicKey: 'key', send } });
  await saveTopic(app);
  const enabled = await inject(app, {
    method: 'PUT', url: '/api/reminders', payload: { endpoint: 'https://fcm.googleapis.com/fcm/send/subscription' },
  });
  expect(enabled.statusCode).toBe(204);
  now = new Date('2026-11-08T14:00:00Z');

  let closing: Promise<unknown> | undefined;
  try {
    await vi.advanceTimersByTimeAsync(300_000);
    expect(send).toHaveBeenCalledTimes(1);
    closing = app.close();
    await setImmediate();
    expect(closePaseo).not.toHaveBeenCalled();
  } finally {
    delivery.resolve();
    await closing;
  }
  expect(closePaseo).toHaveBeenCalledTimes(1);
});

test('retries failed workspace archival without starting another attempt while Paseo is pending', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const paseo = new FakePaseo();
  const archive = Promise.withResolvers<void>();
  const archiveWorkspace = vi.spyOn(paseo, 'archiveWorkspace')
    .mockImplementationOnce(() => archive.promise);
  const app = openApp({ ai: { paseo, repository: 'C:/Home' } });
  const pending = async () => (await inject(app, '/api/library/pending-workspace-cleanup')).json();
  const topic = await saveTopic(app);
  const task = await inject(app, {
    method: 'POST', url: topic + '/tasks', payload: { text: 'Check the gate width', owner: 'ai', requestId: randomUUID() },
  });
  expect(task.statusCode).toBe(201);
  expect((await inject(app, {
    method: 'POST', url: topic + '/tasks/' + task.json().thread.at(-1).id + '/runs', payload: { includedTopicIds: [] },
  })).statusCode).toBe(202);
  const { id, agentId, hostId, workspaceId } = paseo.launches[0];
  paseo.emit(agentId, {
    status: 'turn-ended', agentId, turnId: 'done', outcome: 'completed',
    finalMessage: JSON.stringify({ version: 1, runId: id, kind: 'report', reportMarkdown: 'Gate width: 90 cm.' }),
  });
  expect((await inject(app, '/api/reports/' + id)).statusCode).toBe(200);
  expect((await inject(app, { method: 'POST', url: topic + '/archive' })).statusCode).toBe(200);

  try {
    expect((await inject(app, { method: 'DELETE', url: topic })).statusCode).toBe(204);
    expect(await pending()).toEqual({ pending: 1 });
    expect(archiveWorkspace).toHaveBeenCalledExactlyOnceWith({ hostId, workspaceId });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(archiveWorkspace).toHaveBeenCalledTimes(1);
    archive.reject(new Error('Paseo unavailable'));
    await setImmediate();
    expect(await pending()).toEqual({ pending: 1 });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(archiveWorkspace).toHaveBeenCalledTimes(2);
    expect(await pending()).toEqual({ pending: 0 });
  } finally {
    archive.resolve();
    await setImmediate();
  }
});

test('rejects a blank Topic name and reports a missing task on completion', async () => {
  const app = openApp();
  const url = await saveTopic(app);
  const blank = await inject(app, { method: 'PATCH', url, payload: { title: '  ' } });
  expect(blank.statusCode).toBe(400);
  expect(blank.json()).toEqual({ message: 'Enter a Topic name.' });
  const rename = await inject(app, { method: 'PATCH', url, payload: { title: '  Garden gate  ' } });
  expect(rename.statusCode).toBe(200);
  expect(rename.json().title).toBe('Garden gate');
  const missingTask = await inject(app, { method: 'POST', url: url + '/tasks/missing/complete' });
  expect(missingTask.statusCode).toBe(404);
  expect(missingTask.json()).toEqual({ message: 'Task not found.' });
  const deletion = await inject(app, { method: 'DELETE', url });
  expect(deletion.statusCode).toBe(409);
  expect(deletion.json().message).toMatch(/archive/i);
});
