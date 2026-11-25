import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createApp } from './app.ts';

it('persists the single Active Topic in SQLite and clears only the chosen Topic', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-focus-'));
  const databasePath = join(directory, 'home.sqlite');
  let app = createApp({ databasePath });

  async function capture(text: string) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/captures',
      payload: { text, requestId: randomUUID() },
    });
    expect(response.statusCode).toBe(201);
    return response.json<{ id: string }>().id;
  }

  function activeTopic(id: string, method: 'PUT' | 'DELETE') {
    return app.inject({ method, url: '/api/topics/' + id + '/active' });
  }

  try {
    const gate = await capture('Check how the gate fits after rain.');
    const path = await capture('Look at the puddle by the steps.');
    expect((await activeTopic(gate, 'PUT')).json()).toEqual({ activeTopicId: gate });
    expect((await activeTopic(path, 'PUT')).json()).toEqual({ activeTopicId: path });
    expect((await activeTopic(randomUUID(), 'PUT')).statusCode).toBe(404);

    await app.close();
    app = createApp({ databasePath });
    expect((await app.inject('/api/focus')).json()).toEqual({
      activeTopic: { id: path, title: 'Look at the puddle by the steps.', nextTask: null },
      unfinishedWork: [],
    });
    expect((await activeTopic(gate, 'DELETE')).json()).toEqual({ activeTopicId: path });
    expect((await activeTopic(path, 'DELETE')).json()).toEqual({ activeTopicId: null });

    await app.close();
    app = createApp({ databasePath });
    expect((await app.inject('/api/active-topic')).json()).toEqual({ activeTopicId: null });
  } finally {
    await app.close();
    rmSync(directory, { recursive: true });
  }
});
