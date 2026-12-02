
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import type { LaunchIntent, WorkspaceAddress } from './paseo-adapter.ts';
import { expect, test } from 'vitest';
import { createApp } from './app.ts';
import { FakePaseo } from './fake-paseo.ts';

test('requires archival and removes the Topic and its Thread from Home', async () => {
  const app = createApp({ databasePath: ':memory:' });
  try {
    const payload = { text: 'Replace the garden gate', requestId: randomUUID() };
    const save = () => app.inject({ method: 'POST', url: '/api/captures', payload });
    const { id } = (await save()).json();
    const url = '/api/topics/' + id;
    const remove = () => app.inject({ method: 'DELETE', url });

    await app.inject({ method: 'POST', url: url + '/revisit' });
    await app.inject({ method: 'POST', url: url + '/notes', payload: {
      kind: 'reflection', text: 'The hinges are rusted.', requestId: randomUUID(),
    } });
    await app.inject({ method: 'POST', url: url + '/captures', payload: {
      text: 'Measure the gate.', requestId: randomUUID(),
    } });
    await app.inject({ method: 'POST', url: url + '/tasks', payload: {
      text: 'Check the latch.', owner: 'user', requestId: randomUUID(),
    } });
    expect((await remove()).statusCode).toBe(409);
    await app.inject({ method: 'POST', url: url + '/archive' });
    await app.inject({ method: 'POST', url: url + '/restore' });
    expect((await remove()).statusCode).toBe(409);
    await app.inject({ method: 'POST', url: url + '/archive' });
    expect((await remove()).statusCode).toBe(204);
    expect((await app.inject(url)).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: url + '/revisit' })).statusCode).toBe(404);
    expect((await remove()).statusCode).toBe(404);
    expect((await app.inject('/api/library/archived')).json()).toEqual([]);
    expect((await app.inject('/api/library')).json().captures).toEqual([]);
    expect((await save()).statusCode).toBe(201);
  } finally {
    await app.close();
  }
});


test('detaches a surviving Initiative and removes a deleted Initiative’s link from its source', async () => {
  const app = createApp({ databasePath: ':memory:' });
  try {
    async function startInitiative(text: string) {
      const source = (await app.inject({ method: 'POST', url: '/api/captures', payload: {
        text, requestId: randomUUID(),
      } })).json();
      const sourceUrl = '/api/topics/' + source.id;
      const initiative = await app.inject({
        method: 'POST', url: sourceUrl + '/captures/' + source.captures[0].id + '/initiative',
        payload: { title: 'Gate project', summary: 'Choose a replacement gate' },
      });
      expect(initiative.statusCode).toBe(201);
      return { sourceUrl, initiativeUrl: '/api/topics/' + initiative.json().id };
    }

    async function remove(url: string) {
      await app.inject({ method: 'POST', url: url + '/archive' });
      expect((await app.inject({ method: 'DELETE', url })).statusCode).toBe(204);
    }

    const first = await startInitiative('Old gate');
    await remove(first.sourceUrl);
    const surviving = (await app.inject(first.initiativeUrl)).json();
    expect(surviving.initiative).toMatchObject({ sourceCaptureId: null, sourceTopicId: null, summary: 'Choose a replacement gate' });
    expect(surviving.thread).toMatchObject([{ kind: 'initiative-started', sourceCaptureId: null }]);
    expect((await app.inject('/api/library')).json().initiatives).toMatchObject([{ topicId: surviving.id }]);

    const second = await startInitiative('Side gate');
    await remove(second.initiativeUrl);
    const source = (await app.inject(second.sourceUrl)).json();
    expect(source.thread).toMatchObject([{ kind: 'original-capture', text: 'Side gate' }]);
  } finally {
    await app.close();
  }
});


test('blocks deletion during a run and retains its workspace for cleanup after completion', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: 'C:/Home' } });
  try {
    async function save(text: string) {
      return (await app.inject({ method: 'POST', url: '/api/captures', payload: {
        text, requestId: randomUUID(),
      } })).json();
    }

    const topic = await save('Old gate dimensions');
    const other = await save('Choose hinges');
    for (const [owner, includedTopicIds] of [[topic, []], [other, [topic.id]]] as const) {
      const url = '/api/topics/' + owner.id;
      const task = await app.inject({ method: 'POST', url: url + '/tasks', payload: {
        text: 'Check dimensions', owner: 'ai', requestId: randomUUID(),
      } });
      expect((await app.inject({
        method: 'POST', url: url + '/tasks/' + task.json().thread.at(-1).id + '/runs', payload: { includedTopicIds },
      })).statusCode).toBe(202);
    }

    const url = '/api/topics/' + topic.id;
    const remove = () => app.inject({ method: 'DELETE', url });
    await app.inject({ method: 'POST', url: url + '/archive' });
    const blocked = await remove();
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().message).toMatch(/work.*finish/i);

    for (const { id, agentId } of paseo.launches) {
      paseo.emit(agentId, {
        status: 'turn-ended', agentId, turnId: 'done', outcome: 'completed',
        finalMessage: JSON.stringify({ version: 1, runId: id, kind: 'report', reportMarkdown: 'Gate width: 90 cm.' }),
      });
    }
    const reportUrl = '/api/reports/' + paseo.launches[1].id;
    const before = await app.inject(reportUrl);
    expect(before.statusCode).toBe(200);
    expect(before.json().text).toBe('Gate width: 90 cm.');
    expect((await app.inject({ method: 'POST', url: url + '/restore' })).statusCode).toBe(200);
    expect(paseo.archivedWorkspaces).toEqual([]);
    await app.inject({ method: 'POST', url: url + '/archive' });
    expect((await remove()).statusCode).toBe(204);
    expect((await app.inject(url)).statusCode).toBe(404);
    await expect.poll(() => paseo.archivedWorkspaces).toEqual([paseo.launches[0].workspaceId]);

    const context = await save('Copied context: 90 cm.');
    const added = await app.inject({ method: 'POST', url: '/api/topics/' + other.id + '/tasks', payload: {
      text: 'Compare latch dimensions', owner: 'ai', requestId: randomUUID(),
    } });
    expect((await app.inject({
      method: 'POST', url: '/api/topics/' + other.id + '/tasks/' + added.json().thread.at(-1).id + '/runs',
      payload: { includedTopicIds: [context.id] },
    })).statusCode).toBe(202);
    const copied = paseo.launches[2];
    paseo.emit(copied.agentId, {
      status: 'turn-ended', agentId: copied.agentId, turnId: 'copied', outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, runId: copied.id, kind: 'report', reportMarkdown: 'Copied context: 90 cm.' }),
    });
    const copiedUrl = '/api/reports/' + copied.id;
    const saved = await app.inject(copiedUrl);
    expect(saved.statusCode).toBe(200);
    expect(saved.json().text).toBe('Copied context: 90 cm.');
    await app.inject({ method: 'POST', url: '/api/topics/' + context.id + '/archive' });
    expect((await app.inject({ method: 'DELETE', url: '/api/topics/' + context.id })).statusCode).toBe(204);
    expect((await app.inject(copiedUrl)).json()).toEqual(saved.json());
    expect((await app.inject(reportUrl)).json()).toEqual(before.json());
  } finally {
    await app.close();
  }
});


test('only one of restoring and deleting an Archived Topic can succeed', async () => {
  const app = createApp({ databasePath: ':memory:' });
  try {
    const { id } = (await app.inject({ method: 'POST', url: '/api/captures', payload: {
      text: 'Check the hinges', requestId: randomUUID(),
    } })).json();
    const url = '/api/topics/' + id;
    await app.inject({ method: 'POST', url: url + '/archive' });

    const [restore, remove] = await Promise.all([
      app.inject({ method: 'POST', url: url + '/restore' }),
      app.inject({ method: 'DELETE', url }),
    ]);
    const opened = await app.inject(url);
    if (restore.statusCode === 200) {
      expect(remove.statusCode).toBe(409);
      expect(opened.json()).toMatchObject({ id, archivedAt: null });
    } else {
      expect(restore.statusCode).toBe(404);
      expect(remove.statusCode).toBe(204);
      expect(opened.statusCode).toBe(404);
    }
  } finally {
    await app.close();
  }
});

test('waits for Wayfinder dispatch and retries dedicated workspace archival after restart', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-workspace-cleanup-'));
  const launchResponse = Promise.withResolvers<void>();
  const paseo = new class extends FakePaseo {
    connected = true;
    attempts: WorkspaceAddress[] = [];

    override async launch(intent: LaunchIntent): ReturnType<FakePaseo["launch"]> {
      await super.launch(intent);
      await launchResponse.promise;
      throw new Error('Launch response lost after the result arrived');
    }

    override async hostId() {
      if (!this.connected) throw new Error('Paseo is offline');
      return super.hostId();
    }

    override async archiveWorkspace(address: WorkspaceAddress) {
      this.attempts.push(address);
      if (this.attempts.length === 1) throw new Error('Temporary Paseo error');
      await super.archiveWorkspace(address);
      if (this.attempts.length === 2) throw new Error('Archival response lost');
    }
  }();
  const alias = new class extends FakePaseo {
    override async hostId() {
      await setImmediate();
      return paseo.hostId();
    }
  }();
  const options = {
    databasePath: join(directory, 'home.sqlite'),
    ai: {
      paseo, repository: join(directory, 'different-repository'), wayfinderTracker: directory,
      draftHost: { paseo: alias, projects: {} },
    },
  };
  let app = createApp(options);
  const pending = async () => (await app.inject('/api/library/pending-workspace-cleanup')).json();
  try {
    const topic = (await app.inject({ method: 'POST', url: '/api/captures', payload: {
      text: 'Explore the replacement gate', requestId: randomUUID(),
    } })).json();
    const url = '/api/topics/' + topic.id;
    const started = Promise.resolve(app.inject({
      method: 'POST', url: url + '/captures/' + topic.captures[0].id + '/wayfinder',
      payload: { requestId: randomUUID() },
    }));
    await expect.poll(() => paseo.launches.length).toBe(1);
    const { id, hostId, agentId, workspaceId } = paseo.launches[0];
    paseo.emit(agentId, {
      status: 'turn-ended', agentId, turnId: 'done', outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, runId: id, kind: 'no_map' }),
    });

    await app.inject({ method: 'POST', url: url + '/archive' });
    expect((await app.inject({ method: 'DELETE', url })).statusCode).toBe(409);
    launchResponse.resolve();
    expect((await started).statusCode).toBe(202);
    paseo.connected = false;
    expect((await app.inject({ method: 'DELETE', url })).statusCode).toBe(204);
    expect((await app.inject(url)).statusCode).toBe(404);
    expect(await pending()).toEqual({ pending: 1 });
    expect(paseo.attempts).toEqual([]);

    await app.close();
    paseo.connected = true;
    app = createApp(options);
    expect(await pending()).toEqual({ pending: 1 });
    // The restarted worker tries the owning host before its periodic retry.
    await setImmediate();
    expect(paseo.attempts).toEqual([{ hostId, workspaceId }]);
    expect(await pending()).toEqual({ pending: 1 });
    await expect.poll(() => paseo.archivedWorkspaces, { timeout: 5_000 }).toEqual([workspaceId]);
    expect(await pending()).toEqual({ pending: 1 });
    await expect.poll(pending, { timeout: 5_000 }).toEqual({ pending: 0 });
    expect(paseo.attempts).toEqual(Array(3).fill({ hostId, workspaceId }));
    expect(paseo.archivedWorkspaces).toEqual([workspaceId]);
    expect(alias.archivedWorkspaces).toEqual([]);
    expect((await app.inject(url)).statusCode).toBe(404);
  } finally {
    launchResponse.resolve();
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  }
}, 10_000);
