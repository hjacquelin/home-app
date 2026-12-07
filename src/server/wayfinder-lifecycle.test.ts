import { randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { createApp } from './app.ts';
import { FakePaseo } from './fake-paseo.ts';
import type { RunObservation, RunRecovery } from './paseo-adapter.ts';

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function fixture(options: { tracker?: 'missing' | 'file' | 'separate'; configured?: boolean; model?: string } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'home-wayfinder-'));
  const checkout = join(directory, 'repo');
  mkdirSync(checkout);
  const tracker = options.tracker ? join(directory, 'tracker') : checkout;
  if (options.tracker === 'file') writeFileSync(tracker, 'not a directory');
  if (options.tracker === 'separate') mkdirSync(tracker);
  const paseo = new FakePaseo();
  const config = {
    databasePath: join(directory, 'home.sqlite'),
    ai: options.configured === false ? undefined : {
      paseo, repository: checkout, wayfinderTracker: tracker, resultDirectory: join(directory, 'results'), model: options.model,
    },
  };
  let app = createApp(config);
  cleanups.push(async () => {
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const capture = async () => (await app.inject({
    method: 'POST', url: '/api/captures', payload: { text: 'Explore a decision', requestId: randomUUID() },
  })).json();
  const topic = await capture();
  const topicUrl = '/api/topics/' + topic.id;
  const captureId = topic.captures[0].id;
  const start = (id: string = randomUUID(), url = topicUrl, source = captureId) => app.inject({
    method: 'POST', url: url + '/wayfinder', payload: { requestId: id },
  });
  const startTopic = (id: string, url = topicUrl) => app.inject({ method: 'POST', url: url + '/wayfinder', payload: { requestId: id } });
  const current = async () => (await app.inject(topicUrl)).json();
  const write = (path: string, body: string | Buffer) => {
    const file = join(tracker, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, body);
    return file;
  };
  const doc = (id: string, query = '') => app.inject('/api/wayfinder/' + id + '/document' + query);
  const relink = (id: string, path: string) => app.inject({
    method: 'POST', url: '/api/wayfinder/' + id + '/relink', payload: { path },
  });
  const restart = async () => {
    await app.close();
    app = createApp(config);
    await app.ready();
  };
  const request = (method: 'POST' | 'DELETE', path: string) => app.inject({ method, url: topicUrl + path });
  return { paseo, tracker, topic, topicUrl, captureId, capture, start, startTopic, current, write, doc, relink, restart, request };
}

const mapPath = '.scratch/plan-2/map.md';
const mapText = '# Plan two   \nLabels: wayfinder:map\n';

test('starts a Topic exploration with its Thread and reopens its map from the Topic', async () => {
  const f = await fixture();
  const id = randomUUID();
  expect((await f.startTopic(id)).statusCode).toBe(202);
  expect(f.paseo.launches).toHaveLength(1);
  const run = f.paseo.launches[0];
  expect(run.taskId).toBe(f.topic.id);
  expect(JSON.parse(run.context)).toMatchObject({ topic: { id: f.topic.id, thread: [expect.objectContaining({ text: 'Explore a decision' })] } });
  expect((await f.current()).wayfinder).toContainEqual(expect.objectContaining({ id, sourceCaptureId: null }));
  expect((await f.startTopic(id)).statusCode).toBe(202);
  expect(f.paseo.launches).toHaveLength(1);
  const other = await f.capture();
  expect((await f.startTopic(id, '/api/topics/' + other.id)).statusCode).toBe(409);
  f.write(mapPath, mapText);
  f.paseo.emit(run.agentId, { status: 'turn-ended', agentId: run.agentId, turnId: 'done', outcome: 'completed', finalMessage: JSON.stringify({ version: 1, runId: id, agentId: run.agentId, kind: 'wayfinder_map', path: mapPath }) });
  expect((await f.doc(id)).json()).toMatchObject({ source: { url: '/topics/' + f.topic.id, kind: 'topic' } });
  expect((await f.current()).thread).toContainEqual(expect.objectContaining({ kind: 'wayfinder-map', sourceCaptureId: null }));
  const secondId = randomUUID();
  await f.startTopic(secondId);
  const second = f.paseo.launches[1];
  f.paseo.emit(second.agentId, { status: 'turn-ended', agentId: second.agentId, turnId: 'done', outcome: 'completed', finalMessage: JSON.stringify({ version: 1, runId: secondId, agentId: second.agentId, kind: 'wayfinder_map', path: mapPath }) });
  expect((await f.current()).thread.filter((entry: { kind: string }) => entry.kind === 'wayfinder-map')).toHaveLength(1);
});

test.each(['missing', 'file', 'disabled'] as const)('reports an unavailable tracker for %s configuration', async configuration => {
  const f = await fixture(configuration === 'disabled' ? { configured: false } : { tracker: configuration });
  const result = await f.start();
  expect(result.statusCode).toBe(503);
  expect(result.json()).toEqual({ message: 'The Wayfinder tracker is unavailable.' });
  expect(f.paseo.launches).toHaveLength(0);
});

test('rejects invalid requests and keeps simultaneous requests for one Capture on one session', async () => {
  const f = await fixture({ model: 'pinned-model' });
  const invalid = await f.start('invalid');
  expect(invalid.statusCode).toBe(400);
  expect(invalid.json()).toEqual({ message: 'Wayfinder request ID is invalid.' });
  const missing = await f.request('POST', '/captures/' + randomUUID() + '/wayfinder');
  expect(missing.statusCode).toBe(404);
  const results = await Promise.all([f.start(), f.start()]);
  expect(results.map(result => result.statusCode)).toEqual([202, 202]);
  expect(f.paseo.launches).toHaveLength(1);
  expect(f.paseo.workspaces).toHaveLength(1);
  const run = f.paseo.launches[0];
  expect(run).toMatchObject({
    model: 'pinned-model', task: 'Wayfinder exploration', taskId: f.topic.id, topicId: f.topic.id,
    purpose: 'wayfinder', workspaceId: f.paseo.workspaces[0].workspaceId,
  });
  expect(JSON.parse(run.context).topic.thread).toContainEqual(expect.objectContaining({ text: 'Explore a decision' }));
  const another = await f.capture();
  const conflict = await f.start(run.id, '/api/topics/' + another.id, another.captures[0].id);
  expect(conflict.statusCode).toBe(409);
  expect(conflict.json()).toEqual({ message: 'This request belongs to another exploration.' });
});

test.each(['workspace', 'session', 'observer'] as const)('retries uncertain %s setup with the reserved identity', async boundary => {
  const f = await fixture({ tracker: 'separate' });
  if (boundary === 'workspace') vi.spyOn(f.paseo, 'createWorkspace').mockResolvedValueOnce('wrong-workspace');
  if (boundary === 'session') vi.spyOn(f.paseo, 'launch').mockResolvedValueOnce({
    hostId: 'other host', workspaceId: 'other workspace', agentId: randomUUID(),
  });
  if (boundary === 'observer') vi.spyOn(f.paseo, 'observe').mockRejectedValueOnce(new Error('offline'));
  const id = randomUUID();
  expect((await f.start(id)).json().wayfinder).toEqual([
    { id, sourceCaptureId: null, status: 'launch-uncertain', session: null },
  ]);
  expect(f.paseo.launches).toHaveLength(0);
  const retried = await f.start(id);
  expect(retried.statusCode).toBe(202);
  expect(retried.json().wayfinder).toEqual([
    { id, sourceCaptureId: null, status: 'launch-uncertain', session: expect.any(Object) },
  ]);
  expect(f.paseo.launches).toHaveLength(1);
  expect(f.paseo.workspaces.at(-1)).toMatchObject({
    topicId: 'wayfinder:' + id, projectId: null, title: 'Wayfinder exploration',
    workspaceId: f.paseo.launches[0].workspaceId,
  });
  expect(f.paseo.launches[0].model).toBe('test-model');
});

test('retains the original host and reconnects a confirmed session when that host returns', async () => {
  const f = await fixture();
  const host = vi.spyOn(f.paseo, 'hostId');
  const observe = vi.spyOn(f.paseo, 'observe');
  await f.start();
  const run = f.paseo.launches[0];
  const before = (await f.current()).wayfinder[0].session;
  host.mockResolvedValue('replacement host');
  await f.restart();
  await expect.poll(async () => (await f.current()).wayfinder[0].status).toBe('launch-uncertain');
  expect(observe).toHaveBeenCalledTimes(1);
  expect((await f.current()).wayfinder[0].session).toEqual(before);
  host.mockResolvedValue(run.hostId);
  await f.start(run.id);
  expect(observe).toHaveBeenCalledTimes(2);
  expect(f.paseo.launches).toHaveLength(1);
  expect(f.paseo.workspaces).toHaveLength(1);
});

test('replays successful turns across subscription loss until their final messages arrive', async () => {
  const f = await fixture();
  const observed: { listener: (event: RunObservation) => void; recovery: RunRecovery }[] = [];
  const original = f.paseo.observe.bind(f.paseo);
  vi.spyOn(f.paseo, 'observe').mockImplementation((run, listener, recovery) => {
    observed.push({ listener, recovery: recovery! });
    return original(run, listener, recovery);
  });
  await f.start();
  const run = f.paseo.launches[0];
  const turn = (turnId: string) => ({ status: 'turn-succeeded' as const, agentId: run.agentId, turnId });
  const ended = (turnId: string, finalMessage: string | null, outcome: 'completed' | 'canceled' = 'completed') =>
    ({ ...turn(turnId), status: 'turn-ended' as const, finalMessage, outcome });
  f.paseo.emit(run.agentId, { status: 'running' }, turn('one'), turn('one'), turn('two'),
    { ...turn('foreign'), agentId: randomUUID() }, turn(''), ended('one', null), ended('two', null, 'canceled'));
  expect((await f.current()).wayfinder[0].status).toBe('unfinished');
  expect(observed[0].recovery.successfulTurns()).toEqual(['one']);
  observed[0].recovery.subscriptionLost();
  await f.start(run.id);
  expect(observed).toHaveLength(2);
  expect(observed[1].recovery.successfulTurns()).toEqual(['one']);
  f.paseo.emit(run.agentId, ended('one', '{}'));
  expect(observed[1].recovery.successfulTurns()).toEqual([]);
  expect((await f.current()).wayfinder[0].status).toBe('awaiting-reply');
  expect(f.paseo.launches).toHaveLength(1);
});

test('ignores malformed and unrelated assistant results before attaching a map exactly once', async () => {
  const f = await fixture();
  f.write(mapPath, mapText);
  await f.start();
  const run = f.paseo.launches[0];
  const payload = { version: 1, runId: run.id, kind: 'wayfinder_map', path: mapPath };
  const deliver = (finalMessage: string, turnId: string = randomUUID()) => f.paseo.emit(run.agentId,
    { status: 'turn-ended', agentId: run.agentId, turnId, outcome: 'completed', finalMessage });
  for (const text of ['{', 'null', JSON.stringify({ ...payload, version: 2 }),
    JSON.stringify({ ...payload, agentId: randomUUID() }), JSON.stringify({ ...payload, kind: 'other' })]) {
    f.paseo.emit(run.agentId, { status: 'running' });
    expect((await f.current()).wayfinder[0].status).toBe('running');
    deliver(text);
    expect((await f.current()).wayfinder[0].status).toBe('awaiting-reply');
    expect((await f.current()).thread).toHaveLength(1);
  }
  deliver(JSON.stringify(payload), '');
  expect((await f.current()).thread).toHaveLength(1);
  deliver(JSON.stringify(payload));
  expect((await f.current()).wayfinder[0].status).toBe('completed');
  expect((await f.current()).thread.at(-1)).toMatchObject({ id: run.id, kind: 'wayfinder-map', text: 'Plan two' });
  f.paseo.emit(run.agentId, { status: 'running' });
  expect((await f.start(run.id)).json().wayfinder[0].status).toBe('completed');
  expect(f.paseo.launches).toHaveLength(1);
  await f.start();
  const second = f.paseo.launches[1];
  f.paseo.emit(second.agentId, {
    status: 'turn-ended', outcome: 'completed', agentId: second.agentId, turnId: 'same-map',
    finalMessage: JSON.stringify({ ...payload, runId: second.id }),
  });
  const current = await f.current();
  expect(current.wayfinder.map((item: { status: string }) => item.status)).toEqual(['completed', 'completed']);
  expect(current.thread.filter((item: { kind: string }) => item.kind === 'wayfinder-map')).toHaveLength(1);
});

test('reopens the map while enforcing distinct child and Spec document requests', async () => {
  const f = await fixture();
  f.write(mapPath, mapText);
  await f.start();
  const run = f.paseo.launches[0];
  const captureUrl = '/topics/' + f.topic.id;
  expect((await f.doc(run.id)).json()).toEqual({
    message: 'The Wayfinder map is unavailable.', source: { url: captureUrl, kind: 'topic' }, canRelink: true,
  });
  expect((await f.doc(randomUUID())).json()).toEqual({ message: 'Wayfinder exploration not found.' });
  expect((await f.relink(run.id, mapPath)).statusCode).toBe(204);
  expect((await f.relink(run.id, mapPath)).json()).toEqual({ message: 'This exploration does not need a replacement map.' });
  expect((await f.doc(run.id, '?spec=1')).json()).toEqual({ message: 'The Spec is unavailable.', source: { url: captureUrl, kind: 'topic' } });
  expect((await f.doc(run.id, '?child=01-child.md')).json()).toEqual({
    message: 'The Wayfinder child ticket is unavailable.', source: { url: captureUrl, kind: 'topic' },
  });
  f.write('.scratch/plan-2/spec.md', '# Spec');
  const child = f.write('.scratch/plan-2/issues/01-child.md', '# Child');
  expect((await f.doc(run.id, '?spec=0')).json()).toEqual({ markdown: mapText, source: { url: captureUrl, kind: 'topic' }, hasSpec: true });
  expect((await f.doc(run.id, '?child=01-child.md')).json()).toEqual({ markdown: '# Child', source: { url: captureUrl, kind: 'topic' }, hasSpec: false });
  expect((await f.doc(run.id, '?child=01-child.md&spec=1')).statusCode).toBe(404);
  const alias = join(dirname(child), '02-alias.md');
  linkSync(child, alias);
  for (const name of ['01-child.md', '02-alias.md', '']) {
    expect((await f.doc(run.id, '?child=' + name)).statusCode).toBe(404);
  }
  rmSync(alias);
  rmSync(child);
  mkdirSync(child);
  expect((await f.doc(run.id, '?child=01-child.md')).statusCode).toBe(404);
  const renamed = '.scratch/renamed/map.md';
  f.write(renamed, '# Placeholder');
  renameSync(join(f.tracker, mapPath), join(f.tracker, renamed));
  writeFileSync(join(f.tracker, renamed), '# New heading\nLabel: wayfinder:map');
  const original = (await f.current()).thread.at(-1);
  expect((await f.relink(run.id, renamed)).statusCode).toBe(204);
  expect((await f.current()).thread.at(-1)).toEqual({ ...original, text: 'New heading' });
});

test('accepts a result published for the bound agent even with an active subscription', async () => {
  const f = await fixture();
  f.write(mapPath, mapText);
  await f.start();
  const run = f.paseo.launches[0];
  const result = { version: 1, runId: run.id, kind: 'wayfinder_map', path: mapPath };
  for (const payload of [result, { ...result, agentId: randomUUID() }]) {
    writeFileSync(run.resultPath!, JSON.stringify(payload));
    expect((await f.start(run.id)).json().thread).toHaveLength(1);
  }
  writeFileSync(run.resultPath!, JSON.stringify({ ...result, agentId: run.agentId }));
  expect((await f.start(run.id)).json().thread.at(-1)).toMatchObject({ id: run.id, text: 'Plan two' });
  await f.restart();
  expect((await f.current()).wayfinder[0].status).toBe('completed');
  expect(f.paseo.launches).toHaveLength(1);
});

test('finishes from a replay received while subscribing without launching the finished exploration', async () => {
  const f = await fixture();
  const unsubscribed = vi.fn();
  vi.spyOn(f.paseo, 'observe').mockImplementation(async (run, listener) => {
    listener({
      status: 'turn-ended', agentId: run.agentId, turnId: 'already-finished', outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, runId: run.id, kind: 'no_map' }),
    });
    return unsubscribed;
  });
  const result = await f.start();
  expect(result.json().wayfinder[0]).toMatchObject({ status: 'no-map', session: null });
  expect(unsubscribed).toHaveBeenCalledOnce();
  expect(f.paseo.launches).toHaveLength(0);
});

test('does not dispatch after the tracker checkout is replaced during subscription', async () => {
  const f = await fixture({ tracker: 'separate' });
  vi.spyOn(f.paseo, 'observe').mockImplementationOnce(async () => {
    renameSync(f.tracker, f.tracker + '-old');
    mkdirSync(f.tracker);
    return () => true;
  });
  expect((await f.start()).json().wayfinder[0]).toMatchObject({ status: 'reference-unavailable', session: null });
  expect(f.paseo.launches).toHaveLength(0);
  await f.restart();
  expect((await f.current()).wayfinder[0]).toMatchObject({ status: 'reference-unavailable', session: null });
  expect(f.paseo.workspaces).toHaveLength(1);
});

test('deleting a finished exploration archives only its established workspace', async () => {
  const f = await fixture({ tracker: 'separate' });
  await f.start();
  const run = f.paseo.launches[0];
  await f.request('POST', '/archive');
  expect((await f.request('DELETE', '')).statusCode).toBe(409);
  expect(f.paseo.archivedWorkspaces).toEqual([]);
  f.paseo.emit(run.agentId,
    { status: 'turn-succeeded', agentId: run.agentId, turnId: 'pending-transcript' },
    {
      status: 'turn-ended', agentId: run.agentId, turnId: 'finished', outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, runId: run.id, kind: 'no_map' }),
    },
  );
  expect((await f.request('DELETE', '')).statusCode).toBe(204);
  await expect.poll(() => f.paseo.archivedWorkspaces).toEqual([run.workspaceId]);
  expect((await f.doc(run.id)).statusCode).toBe(404);
});

test('keeps a removed map link when its proposed replacement already belongs to the Capture', async () => {
  const f = await fixture();
  const firstPath = '.scratch/first/map.md';
  const secondPath = '.scratch/second/map.md';
  f.write(firstPath, '# First\nLabels: wayfinder:map');
  f.write(secondPath, '# Second\nLabels: wayfinder:map');
  const first = randomUUID();
  const second = randomUUID();
  await f.start(first);
  expect((await f.relink(first, firstPath)).statusCode).toBe(204);
  await f.start(second);
  expect((await f.relink(second, secondPath)).statusCode).toBe(204);
  rmSync(join(f.tracker, firstPath));
  const result = await f.relink(first, secondPath);
  expect(result.statusCode).toBe(409);
  expect(result.json()).toEqual({ message: 'This map is already linked or the exploration changed.' });
  expect((await f.doc(first)).statusCode).toBe(404);
  expect((await f.doc(second)).json().markdown).toContain('# Second');
  expect((await f.current()).thread.slice(1)).toEqual([
    expect.objectContaining({ id: first, text: 'First' }),
    expect.objectContaining({ id: second, text: 'Second' }),
  ]);
});

test('retains the configured model and identity after a lost launch response and restart', async () => {
  const f = await fixture({ tracker: 'separate', model: 'original-model' });
  const launched = f.paseo.launch.bind(f.paseo);
  const launch = vi.spyOn(f.paseo, 'launch').mockImplementationOnce(async intent => {
    await launched(intent);
    throw new Error('The launch response was lost');
  });
  const id = randomUUID();
  expect((await f.start(id)).json().wayfinder[0]).toMatchObject({ status: 'launch-uncertain', session: null });
  const initial = launch.mock.calls[0][0];
  await f.restart();
  await f.start(id);
  expect(launch.mock.calls.map(([intent]) => intent)).toEqual([initial, initial]);
  expect(initial.model).toBe('original-model');
  expect((await f.current()).wayfinder[0].session).not.toBeNull();
});

test('does not archive a workspace whose provisioning could not be verified', async () => {
  const f = await fixture({ tracker: 'separate' });
  vi.spyOn(f.paseo, 'createWorkspace').mockResolvedValue('different-workspace');
  const id = randomUUID();
  expect((await f.start(id)).json().wayfinder[0].status).toBe('launch-uncertain');
  f.write(mapPath, mapText);
  expect((await f.relink(id, mapPath)).statusCode).toBe(204);
  await f.request('POST', '/archive');
  expect((await f.request('DELETE', '')).statusCode).toBe(204);
  await f.restart();
  expect(f.paseo.archivedWorkspaces).toEqual([]);
  expect(f.paseo.launches).toHaveLength(0);
});

test('keeps reference-unavailable visible when Paseo returns to waiting', async () => {
  const f = await fixture();
  await f.start();
  const run = f.paseo.launches[0];
  f.paseo.emit(run.agentId, {
    status: 'turn-ended', agentId: run.agentId, turnId: 'missing-map', outcome: 'completed',
    finalMessage: JSON.stringify({ version: 1, runId: run.id, kind: 'wayfinder_map', path: mapPath }),
  }, { status: 'awaiting-reply' });
  expect((await f.current()).wayfinder[0].status).toBe('reference-unavailable');
  f.write(mapPath, mapText);
  f.paseo.emit(run.agentId, {
    status: 'turn-ended', agentId: run.agentId, turnId: 'found-map', outcome: 'completed',
    finalMessage: JSON.stringify({ version: 1, runId: run.id, agentId: run.agentId, kind: 'wayfinder_map', path: mapPath }),
  });
  expect((await f.current()).wayfinder[0].status).toBe('completed');
});

test('reports a missing request ID without reserving or launching a workspace', async () => {
  const f = await fixture();
  const response = await f.request('POST', '/wayfinder');
  expect(response.statusCode).toBe(400);
  expect(response.json()).toEqual({ message: 'Wayfinder request ID is invalid.' });
  expect((await f.current()).wayfinder).toBeUndefined();
  expect(f.paseo.workspaces).toEqual([]);
});

test('accepts a Unicode map slug with a spaced heading and a nested child filename', async () => {
  const f = await fixture();
  const path = '.scratch/plan_東京-2/map.md';
  f.write(path, 'Notes before the heading\r\n#   探索 α   \r\nLabels:\twayfinder:map\t\r\n');
  f.write('.scratch/plan_東京-2/issues/100-探索_2.md', '# Child 100');
  const id = randomUUID();
  await f.start(id);
  expect((await f.relink(id, path)).statusCode).toBe(204);
  expect((await f.current()).thread.at(-1)).toMatchObject({ text: '探索 α' });
  expect((await f.doc(id, '?child=' + encodeURIComponent('100-探索_2.md'))).json().markdown).toBe('# Child 100');
});
