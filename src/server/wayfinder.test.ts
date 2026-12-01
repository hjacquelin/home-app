import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import Fastify from 'fastify';
import { expect, test, vi } from 'vitest';
import { createApp } from './app.ts';
import { FakePaseo } from './fake-paseo.ts';
import { registerWayfinder } from './wayfinder.ts';
import { WorkflowStore } from './workflow-store.ts';

test('Wayfinder does not launch when shutdown removes its newly registered observer', async () => {
  const tracker = mkdtempSync(join(tmpdir(), 'home-wayfinder-'));
  const app = Fastify();
  const store = new WorkflowStore(':memory:');
  const paseo = new FakePaseo();
  const now = () => new Date();
  const stop = registerWayfinder(app, store, now, value => typeof value === 'string', { paseo, repository: tracker });
  const unsubscribe = vi.fn();
  vi.spyOn(paseo, 'observe').mockImplementation(() => {
    // Let Wayfinder register the observer before starting shutdown.
    queueMicrotask(() => queueMicrotask(() => { void stop(); }));
    return Promise.resolve(unsubscribe);
  });
  try {
    const saved = store.saveCapture('Explore', randomUUID(), now().toISOString());
    if (saved.status === 'conflict') throw new Error('Could not create the Capture');
    const { topic } = saved;
    const response = await app.inject({
      method: 'POST', url: '/api/topics/' + topic.id + '/captures/' + topic.captures[0].id + '/wayfinder',
      payload: { requestId: randomUUID() },
    });
    expect(response.statusCode).toBe(202);
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(paseo.launches).toHaveLength(0);
  } finally {
    await stop();
    await app.close();
    store.close();
    rmSync(tracker, { recursive: true, force: true });
  }
});

test('a Capture reopens the exact Wayfinder map and its child after delivery while Home is closed', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-wayfinder-'));
  const tracker = join(directory, 'tracker');
  const paseo = new FakePaseo();
  const options = {
    databasePath: join(directory, 'home.sqlite'),
    ai: { paseo, repository: tracker, resultDirectory: join(directory, 'results') },
  };
  function write(path: string, text: string) {
    const file = join(tracker, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  write('.scratch/decoy/map.md', '# Same title\n\nLabels: wayfinder:map\n');
  write('.scratch/decoy/issues/01-child.md', '# Decoy child');
  write('.scratch/decoy/spec.md', '# Decoy Spec');
  let app = createApp(options);
  try {
    const topic = (await app.inject({ method: 'POST', url: '/api/captures', payload: { text: 'Explore', requestId: randomUUID() } })).json();
    const captureId = topic.captures[0].id;
    const launch = await app.inject({ method: 'POST', url: '/api/topics/' + topic.id + '/captures/' + captureId + '/wayfinder', payload: { requestId: randomUUID() } });
    expect(launch.statusCode).toBe(202);
    expect(launch.json().thread).toHaveLength(1);
    const run = paseo.launches[0]!;
    await app.close();
    write('.scratch/actual/map.md', '# Same title\r\n\r\nLabel: wayfinder:map\r\n\r\n[Child](issues/01-child.md)');
    write('.scratch/actual/issues/01-child.md', '# Child');
    write('.scratch/actual/spec.md', '# Exploration Spec');
    writeFileSync(run.resultPath!, JSON.stringify({ version: 1, runId: run.id, agentId: run.agentId, kind: 'wayfinder_map', path: '.scratch/actual/map.md' }));
    app = createApp(options);
    const topicUrl = '/api/topics/' + topic.id;
    await expect.poll(async () => (await app.inject(topicUrl)).json().thread.filter((entry: { kind: string }) => entry.kind === 'wayfinder-map')).toEqual([
      expect.objectContaining({ sourceCaptureId: captureId, text: 'Same title', id: run.id }),
    ]);
    const documentUrl = '/api/wayfinder/' + run.id + '/document';
    const map = (await app.inject(documentUrl)).json();
    expect(map.markdown).toContain('[Child]');
    expect(map.captureUrl).toBe('/topics/' + topic.id + '#capture-' + captureId);
    expect(map.hasSpec).toBe(true);
    expect((await app.inject(documentUrl + '?child=01-child.md')).json().markdown).toBe('# Child');
    expect((await app.inject(documentUrl + '?spec=1')).json().markdown).toBe('# Exploration Spec');
    expect((await app.inject(documentUrl + '?child=../map.md')).statusCode).toBe(404);
    const outside = join(directory, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, '01-child.md'), '# Private');
    const issues = join(tracker, '.scratch/actual/issues');
    renameSync(issues, issues + '-saved');
    symlinkSync(outside, issues, 'junction');
    expect((await app.inject(documentUrl + '?child=01-child.md')).statusCode).toBe(404);
    expect(paseo.launches).toHaveLength(1);
    renameSync(join(tracker, '.scratch/actual'), join(tracker, '.scratch/moved'));
    expect((await app.inject(documentUrl)).statusCode).toBe(404);
    const relink = (path: string) => app.inject({ method: 'POST', url: '/api/wayfinder/' + run.id + '/relink', payload: { path } });
    write('.scratch/unlabeled/map.md', '# Same title\n\nOrdinary tracker notes');
    expect((await relink('.scratch/unlabeled/map.md')).statusCode).toBe(400);
    expect((await relink('.scratch\\moved\\map.md')).statusCode).toBe(204);
    expect((await app.inject(documentUrl)).json().markdown).toContain('[Child]');
    renameSync(join(tracker, '.scratch/moved/map.md'), join(tracker, '.scratch/moved/old.md'));
    write('.scratch/moved/map.md', '# Same title\n\nLabels: wayfinder:map');
    expect((await app.inject(documentUrl)).statusCode).toBe(404);
    renameSync(tracker, tracker + '-old');
    write('.scratch/moved/map.md', '# Same title\n\nLabels: wayfinder:map');
    expect((await app.inject(documentUrl)).statusCode).toBe(404);
  } finally {
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Wayfinder waits through unrelated or unusable results and records an explicit no-map outcome', async () => {
  const tracker = mkdtempSync(join(tmpdir(), 'home-wayfinder-'));
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: tracker } });
  try {
    const topic = (await app.inject({ method: 'POST', url: '/api/captures', payload: { text: 'Explore', requestId: randomUUID() } })).json();
    const topicUrl = '/api/topics/' + topic.id;
    await app.inject({ method: 'POST', url: topicUrl + '/captures/' + topic.captures[0].id + '/wayfinder', payload: { requestId: randomUUID() } });
    const run = paseo.launches[0]!;
    const deliver = (result: object, agentId = run.agentId, outcome: 'completed' | 'canceled' = 'completed') =>
      paseo.emit(run.agentId, { status: 'turn-ended', agentId, turnId: randomUUID(), outcome,
        finalMessage: JSON.stringify({ version: 1, runId: run.id, ...result }) });
    const status = async () => {
      const current = (await app.inject(topicUrl)).json();
      expect(current.thread).toHaveLength(1);
      return current.wayfinder[0].status;
    };
    deliver({ runId: randomUUID(), kind: 'no_map' });
    expect(await status()).toBe('awaiting-reply');
    deliver({ kind: 'no_map' }, randomUUID());
    expect(await status()).toBe('awaiting-reply');
    deliver({ kind: 'no_map' }, run.agentId, 'canceled');
    expect(await status()).toBe('unfinished');
    deliver({ kind: 'wayfinder_map', path: '.scratch/missing/map.md' });
    expect(await status()).toBe('reference-unavailable');
    deliver({ kind: 'wayfinder_map', path: '../outside/.scratch/actual/map.md' });
    expect(await status()).toBe('reference-unavailable');
    deliver({ kind: 'no_map' });
    expect(await status()).toBe('no-map');
  } finally {
    await app.close();
    rmSync(tracker, { recursive: true, force: true });
  }
});
test.each([true, false])('Wayfinder shares a Topic workspace only for the same checkout (%s)', async same => {
  const repository = mkdtempSync(join(tmpdir(), 'home-wayfinder-workspace-'));
  const tracker = same ? repository : mkdtempSync(join(tmpdir(), 'home-wayfinder-tracker-'));
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository, wayfinderTracker: tracker, projectId: 'home' } });
  try {
    const topic = (await app.inject({ method: 'POST', url: '/api/captures', payload: { text: 'Explore', requestId: randomUUID() } })).json();
    const base = '/api/topics/' + topic.id;
    await app.inject({ method: 'POST', url: base + '/captures/' + topic.captures[0].id + '/wayfinder', payload: { requestId: randomUUID() } });
    const task = (await app.inject({ method: 'POST', url: base + '/tasks', payload: { text: 'Compare', owner: 'ai', requestId: randomUUID() } })).json().thread.at(-1);
    await app.inject({ method: 'POST', url: base + '/tasks/' + task.id + '/runs' });
    expect(paseo.launches).toHaveLength(2);
    expect(paseo.launches[0].workspaceId === paseo.launches[1].workspaceId).toBe(same);
    expect(paseo.workspaces).toHaveLength(same ? 1 : 2);
  } finally {
    await app.close();
  }
});
