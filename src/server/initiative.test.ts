import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createApp } from './app.ts';

it('reuses the first Initiative per Capture across concurrent requests and restart', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-initiative-'));
  const databasePath = join(directory, 'home.sqlite');
  let app = createApp({ databasePath });
  try {
    const source = (await app.inject({ method: 'POST', url: '/api/captures', payload: {
      text: 'Gate needs a new hinge', requestId: randomUUID(),
    } })).json();
    const topic = '/api/topics/' + source.id;
    const start = (title: string) => app.inject({
      method: 'POST', url: `${topic}/captures/${source.captures[0].id}/initiative`,
      payload: { title, summary: 'Repair the gate hinge.' },
    });
    expect((await app.inject('/api/library')).json().initiatives).toEqual([]);
    const responses = await Promise.all([start('Repair the gate'), start('Redo the gate')]);
    expect(responses.map(response => response.statusCode).sort()).toEqual([200, 201]);
    const created = responses.find(response => response.statusCode === 201)!.json();
    expect(responses.find(response => response.statusCode === 200)!.json().id).toBe(created.id);

    await app.close();
    app = createApp({ databasePath });
    expect((await start('Start again')).json().id).toBe(created.id);
    expect((await app.inject(topic)).json().thread).toContainEqual(expect.objectContaining({
      kind: 'initiative-linked', initiativeTopicId: created.id, sourceCaptureId: source.captures[0].id,
    }));
    expect((await app.inject('/api/library')).json()).toMatchObject({
      captures: [{ topicId: source.id, preview: 'Gate needs a new hinge' }],
      initiatives: [{ topicId: created.id, preview: 'Repair the gate hinge.' }],
    });

    const updated = (await app.inject({ method: 'POST', url: topic + '/captures', payload: {
      text: 'Improve the latch too', requestId: randomUUID(),
    } })).json();
    const relatedStart = await app.inject({
      method: 'POST', url: `${topic}/captures/${updated.captures[1].id}/initiative`,
      payload: { title: 'Improve the latch', summary: 'Fix the latch separately.' },
    });
    expect(relatedStart.statusCode).toBe(201);
    expect(relatedStart.json().id).not.toBe(created.id);
  } finally {
    await app.close();
    rmSync(directory, { recursive: true });
  }
});

it('opens a repo Spec linked at creation and keeps approval and the creation event through retries', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-initiative-spec-'));
  writeFileSync(join(directory, 'gate-spec.md'), '# Gate Spec\nCheck the hinge clearance.');
  let now = new Date('2026-11-25T10:00:00.000Z');
  const app = createApp({ databasePath: ':memory:', repoPath: directory, now: () => now });
  try {
    const source = (await app.inject({ method: 'POST', url: '/api/captures', payload: {
      text: 'Gate needs a new hinge', requestId: randomUUID(),
    } })).json();
    const created = (await app.inject({
      method: 'POST', url: `/api/topics/${source.id}/captures/${source.captures[0].id}/initiative`,
      payload: { title: 'Gate', summary: 'Fix the gate.', specReference: 'gate-spec.md' },
    })).json();
    expect(created.initiative.spec).toEqual({ reference: 'gate-spec.md', approvedAt: null });
    expect(created.thread).toMatchObject([{ kind: 'initiative-started', specReference: 'gate-spec.md' }]);
    const base = `/api/topics/${created.id}/spec`;
    const spec = await app.inject(base);
    expect(spec.statusCode).toBe(200);
    expect(spec.headers).toMatchObject({
      'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff',
    });
    expect(spec.body).toBe('# Gate Spec\nCheck the hinge clearance.');

    const conflictingLink = await app.inject({ method: 'POST', url: base, payload: { reference: 'other.md' } });
    expect(conflictingLink.statusCode).toBe(409);
    const approve = () => app.inject({ method: 'POST', url: base + '/approve' });
    expect((await approve()).json().initiative.spec.approvedAt).toBe('2026-11-25T10:00:00.000Z');
    now = new Date('2026-11-25T11:00:00.000Z');
    expect((await approve()).json().initiative.spec.approvedAt).toBe('2026-11-25T10:00:00.000Z');
  } finally {
    await app.close();
    rmSync(directory, { recursive: true });
  }
});

it('serves only existing Markdown files from the Initiative repository', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-initiative-files-'));
  const app = createApp({ databasePath: ':memory:', repoPath: directory });
  try {
    mkdirSync(join(directory, 'directory.md'));
    writeFileSync(join(directory, 'FILE.MD'), '# Gate Spec\n');
    for (const [reference, status] of [
      ['FILE.MD', 200], ['FILE.MD/nested.md', 404], ['directory.md', 404], ['missing.md', 404],
    ] as const) {
      const source = (await app.inject({
        method: 'POST', url: '/api/captures', payload: { text: 'Gate notes', requestId: randomUUID() },
      })).json();
      const created = await app.inject({
        method: 'POST', url: `/api/topics/${source.id}/captures/${source.captures[0].id}/initiative`,
        payload: { title: reference, summary: 'Repair the gate.', specReference: reference },
      });
      expect(created.statusCode).toBe(201);
      const result = await app.inject('/api/topics/' + created.json().id + '/spec');
      expect(result.statusCode, reference).toBe(status);
      if (status === 200) expect(result.body).toBe('# Gate Spec\n');
      else expect(result.json()).toEqual({ message: 'Spec file not found in the Initiative repo.' });
    }
  } finally {
    await app.close();
    rmSync(directory, { recursive: true });
  }
});

it('validates Initiative inputs and records a Spec linked after creation exactly once', async () => {
  let now = new Date('2026-11-25T10:00:00.000Z');
  const app = createApp({ databasePath: ':memory:', now: () => now });
  try {
    const post = (url: string, payload?: object) => app.inject({ method: 'POST', url, payload });
    const source = (await post('/api/captures', { text: 'Gate hinge', requestId: randomUUID() })).json();
    const sourceUrl = '/api/topics/' + source.id;
    const start = sourceUrl + '/captures/' + source.captures[0].id + '/initiative';
    const details = { title: ' Repair gate ', summary: ' Replace the hinge. ' };
    for (const payload of [undefined, {}, { ...details, title: ' ' }, { ...details, summary: false }]) {
      const response = await post(start, payload);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ message: 'Enter an Initiative name and summary.' });
    }
    const missingCapture = await post(sourceUrl + '/captures/absent/initiative', details);
    expect(missingCapture.statusCode).toBe(404);
    expect(missingCapture.json()).toEqual({ message: 'Capture not found in this Topic.' });

    const invalidReferences = [
      ' ', 42, 'https://[invalid', 'https://user@example.com/spec', 'https://:secret@example.com/spec',
      'docs\\gate.md', 'docs/ga\nte.md', 'docs/gate.txt', 'docs/gate?.md', 'docs/#gate.md',
      'C:/gate.md', '/gate.md', 'docs//gate.md', './gate.md', 'docs/../gate.md',
    ];
    for (const specReference of invalidReferences) {
      const response = await post(start, { ...details, specReference });
      expect(response.statusCode, JSON.stringify(specReference)).toBe(400);
      expect(response.json()).toEqual({ message: 'Enter an HTTP or HTTPS URL or a repo-relative Markdown path for the Spec.' });
    }

    expect((await app.inject('/api/library')).json().initiatives).toEqual([]);
    const created = await post(start, { ...details, specReference: '' });
    expect(created.statusCode).toBe(201);
    const { id } = created.json();
    const base = '/api/topics/' + id;
    const started = {
      kind: 'initiative-started', text: 'Replace the hinge.', initiativeTopicId: id,
      sourceTopicId: source.id, sourceCaptureId: source.captures[0].id, specReference: null,
      createdAt: '2026-11-25T10:00:00.000Z',
    };
    expect(created.json()).toMatchObject({
      title: 'Repair gate', initiative: { summary: started.text, spec: null }, thread: [started],
    });
    expect((await post(base + '/spec')).statusCode).toBe(400);
    expect((await post(base + '/spec/approve')).json()).toEqual({ message: 'Link a Spec before approving it.' });
    expect((await post(base + '/spec/approve')).statusCode).toBe(409);
    for (const path of ['/spec', '/spec/approve']) {
      const response = await post(sourceUrl + path, { reference: 'gate.md' });
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ message: 'Initiative not found.' });
    }

    now = new Date('2026-11-25T11:00:00.000Z');
    const reference = 'http://example.com/gate';
    const linked = await post(base + '/spec', { reference: ' HTTP://Example.COM:80/gate ' });
    expect(linked.statusCode).toBe(200);
    expect(linked.json().initiative.spec).toEqual({ reference, approvedAt: null });
    const events = [started, {
      ...started, kind: 'spec-linked', text: reference, specReference: reference, createdAt: now.toISOString(),
    }];
    expect(linked.json().thread).toMatchObject(events);
    expect((await app.inject(base + '/spec')).statusCode).toBe(404);

    now = new Date('2026-11-25T12:00:00.000Z');
    const retry = await post(base + '/spec', { reference });
    expect(retry.statusCode).toBe(200);
    expect(retry.json().thread).toMatchObject(events);
    const approved = await post(base + '/spec/approve');
    expect(approved.statusCode).toBe(200);
    expect(approved.json().initiative.spec).toEqual({ reference, approvedAt: now.toISOString() });
    expect(approved.json().thread).toMatchObject(events);
  } finally {
    await app.close();
  }
});
