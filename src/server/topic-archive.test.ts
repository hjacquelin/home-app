import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { createApp } from './app.ts';
import { FakePaseo } from './fake-paseo.ts';

test('archives a Topic, clears Active, keeps its Thread readable, and restores its Library entry', async () => {
  const app = createApp({ databasePath: ':memory:' });
  try {
    const saved = await app.inject({ method: 'POST', url: '/api/captures', payload: {
      text: 'Repair the gate', requestId: randomUUID(),
    } });
    const { id } = saved.json();
    const url = '/api/topics/' + id;
    expect(saved.json().archivedAt).toBeNull();
    await app.inject({ method: 'PUT', url: url + '/active' });
    const archive = await app.inject({ method: 'POST', url: url + '/archive' });
    expect(archive.statusCode).toBe(200);
    expect(archive.json().archivedAt).toEqual(expect.any(String));
    expect((await app.inject('/api/library')).json().captures).toEqual([]);
    expect((await app.inject('/api/library/archived')).json()).toMatchObject([{ topicId: id }]);
    expect((await app.inject('/api/focus')).json()).toEqual({ activeTopic: null, unfinishedWork: [] });
    expect((await app.inject(url)).json().thread).toEqual(saved.json().thread);

    expect((await app.inject({ method: 'POST', url: url + '/restore' })).json().archivedAt).toBeNull();
    expect((await app.inject('/api/library')).json().captures).toMatchObject([{ topicId: id }]);
    expect((await app.inject('/api/library/archived')).json()).toEqual([]);
    expect((await app.inject('/api/active-topic')).json()).toEqual({ activeTopicId: null });
  } finally {
    await app.close();
  }
});

test('blocks stale edits and starts while allowing an existing AI run to save its report', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: 'C:/Home' } });
  try {
    const capture = (await app.inject({ method: 'POST', url: '/api/captures', payload: {
      text: 'Repair the gate', requestId: randomUUID(),
    } })).json();
    const url = '/api/topics/' + capture.id;
    const added = await app.inject({ method: 'POST', url: url + '/tasks', payload: {
      text: 'Compare hinges', owner: 'ai', requestId: randomUUID(),
    } });
    const taskUrl = url + '/tasks/' + added.json().thread.at(-1).id;
    expect((await app.inject({ method: 'POST', url: taskUrl + '/runs' })).statusCode).toBe(202);
    await app.inject({ method: 'POST', url: url + '/archive' });

    expect((await app.inject({ method: 'PATCH', url, payload: { title: 'Stale edit' } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: url + '/captures', payload: {
      text: 'Stale Capture', requestId: randomUUID(),
    } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: taskUrl + '/complete' })).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: taskUrl + '/runs' })).statusCode).toBe(409);
    expect((await app.inject({ method: 'PUT', url: url + '/active' })).statusCode).toBe(409);

    const { id, agentId } = paseo.launches[0];
    const reportMarkdown = 'The brass hinge fits.';
    paseo.emit(agentId, {
      status: 'turn-ended', agentId, turnId: 'archive-turn', outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, runId: id, kind: 'report', reportMarkdown }),
    });
    expect((await app.inject(url)).json().thread.slice(-2)).toMatchObject([
      { kind: 'task', status: 'done' },
      { kind: 'report', text: reportMarkdown },
    ]);
    expect((await app.inject('/api/reports/pending')).json()).toEqual([]);
    expect((await app.inject({ method: 'POST', url: '/api/reports/' + id + '/review' })).statusCode).toBe(409);

    await app.inject({ method: 'POST', url: url + '/restore' });
    expect((await app.inject({ method: 'PATCH', url, payload: { title: 'Garden gate' } })).json().title).toBe('Garden gate');
    expect((await app.inject('/api/reports/pending')).json()).toMatchObject([{ id }]);
  } finally {
    await app.close();
  }
});

test('rejects archived material selected as context by a stale client', async () => {
  const paseo = new FakePaseo();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: 'C:/Home' } });
  try {
    const save = async (text: string) => (await app.inject({ method: 'POST', url: '/api/captures', payload: {
      text, requestId: randomUUID(),
    } })).json();
    const current = await save('Repair the gate');
    const context = await save('Old hinge dimensions');
    const url = '/api/topics/' + current.id;
    const added = await app.inject({ method: 'POST', url: url + '/tasks', payload: {
      text: 'Compare hinges', owner: 'ai', requestId: randomUUID(),
    } });
    const runUrl = url + '/tasks/' + added.json().thread.at(-1).id + '/runs';
    const included = { includedTopicIds: [context.id] };
    const selection = { captureIds: [context.captures[0].id] };
    const preview = await app.inject({ method: 'POST', url: '/api/usage-review/preview', payload: selection });
    expect(preview.statusCode).toBe(200);

    const contextUrl = '/api/topics/' + context.id;
    await app.inject({ method: 'POST', url: contextUrl + '/archive' });
    expect((await app.inject({ method: 'POST', url: runUrl, payload: included })).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: url + '/captures/' + current.captures[0].id + '/thinking',
      payload: { ...included, requestId: randomUUID() },
    })).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: '/api/usage-review/runs',
      payload: { ...selection, revision: preview.json().revision, requestId: randomUUID() },
    })).statusCode).toBe(409);
    expect(paseo.launches).toHaveLength(0);
    expect((await app.inject('/api/usage-review')).json().captures).toMatchObject([{ topicId: current.id }]);

    await app.inject({ method: 'POST', url: contextUrl + '/restore' });
    expect((await app.inject({ method: 'POST', url: runUrl, payload: included })).statusCode).toBe(202);
  } finally {
    await app.close();
  }
});


test('opens a Topic created before archival was introduced and persists its archived state', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-topic-archive-'));
  const databasePath = join(directory, 'home.db');
  const id = randomUUID();
  const url = '/api/topics/' + id;
  try {
    const legacy = new DatabaseSync(databasePath);
    try {
      legacy.exec('CREATE TABLE topics (id TEXT PRIMARY KEY, title TEXT) STRICT');
      legacy.prepare('INSERT INTO topics (id, title) VALUES (?, ?)').run(id, 'Garden gate');
    } finally {
      legacy.close();
    }

    const app = createApp({ databasePath });
    try {
      expect((await app.inject(url)).json()).toMatchObject({ id, title: 'Garden gate', archivedAt: null });
      expect((await app.inject({ method: 'POST', url: url + '/archive' })).statusCode).toBe(200);
    } finally {
      await app.close();
    }

    const reopened = createApp({ databasePath });
    try {
      expect((await reopened.inject(url)).json()).toMatchObject({ id, archivedAt: expect.any(String) });
    } finally {
      await reopened.close();
    }
  } finally {
    rmSync(databasePath, { force: true });
    rmdirSync(directory);
  }
});
