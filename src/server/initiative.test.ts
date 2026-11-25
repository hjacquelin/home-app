import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
    expect((await app.inject(base)).body).toContain('Check the hinge clearance.');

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
