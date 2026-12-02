import { randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { createApp } from './app.ts';
import { FakePaseo } from './fake-paseo.ts';
import type { LaunchIntent, RunObservation } from './paseo-adapter.ts';
import type { Topic } from '../domain/workflow.ts';

class LostResponsePaseo extends FakePaseo {
  override async launch(intent: LaunchIntent) {
    const address = await super.launch(intent);
    if (this.launches.length === 1) throw new Error('Connection dropped after daemon accepted launch');
    return address;
  }
}

function fixture(paseo: FakePaseo = new FakePaseo()) {
  const directory = mkdtempSync(join(tmpdir(), 'home-recovery-'));
  const options = { databasePath: join(directory, 'home.sqlite'), ai: { paseo, repository: directory, resultDirectory: directory } };
  let app = createApp(options);
  let topicUrl: string;
  let runUrl: string;
  return {
    async replayOpen(status: RunObservation['status']) {
      for (let replay = 0; replay < 2; replay++) {
        await this.restart();
        expect(await this.task()).toMatchObject({ status: 'open', run: { status } });
        expect(await this.pending()).toEqual([]);
      }
    },
    async launch() {
      const capture = await app.inject({
        method: 'POST', url: '/api/captures', payload: { text: 'The garden gate sticks', requestId: randomUUID() },
      });
      topicUrl = '/api/topics/' + capture.json().id;
      const added = await app.inject({
        method: 'POST', url: topicUrl + '/tasks',
        payload: { text: 'Compare replacement hinges', owner: 'ai', requestId: randomUUID() },
      });
      runUrl = topicUrl + '/tasks/' + added.json().thread.at(-1).id + '/runs';
      await app.inject({ method: 'POST', url: runUrl });
      return paseo.launches.at(-1)!;
    },
    async retry() {
      return app.inject({ method: 'POST', url: runUrl });
    },
    async archive() {
      return app.inject({ method: 'POST', url: topicUrl + '/archive' });
    },
    async remove() {
      return app.inject({ method: 'DELETE', url: topicUrl });
    },
    async task() {
      const topic = (await app.inject(topicUrl)).json<Topic>();
      return topic.thread.find(entry => entry.kind === 'task');
    },
    async pending() {
      return (await app.inject('/api/reports/pending')).json();
    },
    async disconnect() { await app.close(); },
    async restart() {
      await app.close();
      app = createApp(options);
      await app.ready();
      // The fake adapter replays history and resolves its calls without I/O.
      // Let the startup worker settle before reading the API, even when it skips a run.
      await setImmediate();
    },
    async close() {
      await app.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

it('confirms an uncertain launch only after the owning host returns the saved session address', async () => {
  const paseo = new class extends LostResponsePaseo {
    foreignHost = false;

    override async hostId() {
      if (!this.foreignHost) return super.hostId();
      return 'foreign host';
    }

    override async launch(intent: LaunchIntent) {
      const address = await super.launch(intent);
      return this.launches.length === 2 ? { ...address, workspaceId: 'different workspace' } : address;
    }
  }();
  const home = fixture(paseo);
  try {
    const run = await home.launch();
    paseo.emit(run.agentId, { status: 'awaiting-reply' });
    paseo.foreignHost = true;
    await home.restart();
    expect(paseo.launches).toHaveLength(1);
    paseo.foreignHost = false;
    await home.restart();
    expect(await home.task()).toMatchObject({
      status: 'open', run: { id: run.id, status: 'launch-uncertain' },
    });
    expect(paseo.launches).toHaveLength(2);
    await home.restart();
    expect(await home.task()).toMatchObject({
      status: 'open', run: { id: run.id, session: { nativeUrl: 'paseo://h/local%20pc/agent/' + run.agentId } },
    });
    expect(paseo.launches).toHaveLength(3);
    expect(new Set(paseo.launches.map(({ agentId }) => agentId))).toEqual(new Set([run.agentId]));
  } finally {
    await home.close();
  }
});

it('recovers a current atomically published report after a later reply and only queues it once', async () => {
  const paseo = new FakePaseo();
  const home = fixture(paseo);
  try {
    const run = await home.launch();
    paseo.emit(run.agentId, { status: 'awaiting-reply' });
    expect(await home.task()).toMatchObject({ status: 'open', run: { status: 'awaiting-reply' } });
    paseo.emit(run.agentId, { status: 'turn-succeeded', agentId: run.agentId, turnId: 'original-turn' });
    await home.disconnect();

    expect(run.resultPath).toEqual(expect.any(String));
    const path = run.resultPath!;
    const result = { version: 1, kind: 'report', runId: run.id, agentId: run.agentId, reportMarkdown: 'The brass hinge fits.' };
    writeFileSync(path + '.tmp', JSON.stringify(result));
    renameSync(path + '.tmp', path);
    paseo.emit(run.agentId, {
      status: 'turn-ended', agentId: run.agentId, turnId: 'original-turn', outcome: 'completed', finalMessage: null,
    }, {
      status: 'turn-ended', agentId: run.agentId, turnId: 'later-turn', outcome: 'completed', finalMessage: 'ACK',
    });

    for (let replay = 0; replay < 2; replay++) {
      await home.restart();
      expect(await home.pending()).toMatchObject([{ id: run.id, text: result.reportMarkdown, reviewedAt: null }]);
      expect(await home.task()).toMatchObject({ status: 'done', run: { id: run.id, status: 'completed' } });
    }
  } finally {
    await home.close();
  }
});

it('recovers a report from transcript history when Home recorded success before losing the transcript', async () => {
  const paseo = new FakePaseo();
  const home = fixture(paseo);
  try {
    const run = await home.launch();
    paseo.emit(run.agentId, { status: 'turn-succeeded', agentId: run.agentId, turnId: 'original-turn' });
    paseo.emit(run.agentId, {
      status: 'turn-ended', agentId: run.agentId, turnId: 'original-turn', outcome: 'completed', finalMessage: null,
    });
    expect(await home.task()).toMatchObject({ status: 'open' });
    await home.disconnect();
    paseo.emit(run.agentId, {
      status: 'turn-ended', agentId: run.agentId, turnId: 'original-turn', outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, kind: 'report', runId: run.id, reportMarkdown: 'The brass hinge fits.' }),
    }, {
      status: 'turn-ended', agentId: run.agentId, turnId: 'newer-turn', outcome: 'completed', finalMessage: 'ACK',
    });
    await home.restart();
    expect(await home.pending()).toMatchObject([{ id: run.id, text: 'The brass hinge fits.' }]);
    expect(await home.task()).toMatchObject({ status: 'done' });
  } finally {
    await home.close();
  }
});

it.each(['awaiting-reply', 'awaiting-permission'] as const)('leaves the task open while %s', async state => {
  const paseo = new FakePaseo();
  const home = fixture(paseo);
  try {
    const run = await home.launch();
    if (state === 'awaiting-permission') {
      writeFileSync(run.resultPath! + '.tmp', JSON.stringify({
        version: 1, kind: 'report', runId: run.id, agentId: run.agentId, reportMarkdown: 'The brass hinge fits.',
      }));
      renameSync(run.resultPath! + '.tmp', run.resultPath!);
    }
    paseo.emit(run.agentId, { status: state });
    await home.replayOpen(state);
  } finally {
    await home.close();
  }
});

it.each([
  { state: 'canceled', outcome: 'canceled', recorded: true, finalMessage: 'report', expected: 'unfinished' },
  { state: 'failed', outcome: 'failed', recorded: true, finalMessage: 'report', expected: 'unfinished' },
  { state: 'ambiguous', outcome: 'completed', recorded: false, finalMessage: 'report', expected: 'awaiting-reply' },
  { state: 'missing', outcome: 'completed', recorded: true, finalMessage: null, expected: 'awaiting-reply' },
  { state: 'invalid', outcome: 'completed', recorded: true, finalMessage: 'Invalid report', expected: 'awaiting-reply' },
] as const)('leaves the task open after replaying a $state turn', async ({ outcome, recorded, finalMessage, expected }) => {
  const paseo = new FakePaseo();
  const home = fixture(paseo);
  try {
    const run = await home.launch();
    if (recorded) paseo.emit(run.agentId, { status: 'turn-succeeded', agentId: run.agentId, turnId: 'original-turn' });
    await home.disconnect();
    paseo.emit(run.agentId, {
      status: 'turn-ended', agentId: run.agentId, turnId: 'original-turn', outcome,
      finalMessage: finalMessage === 'report'
        ? JSON.stringify({ version: 1, kind: 'report', runId: run.id, reportMarkdown: 'The brass hinge fits.' })
        : finalMessage,
    });
    await home.replayOpen(expected);
  } finally {
    await home.close();
  }
});

it.each(['wrong run', 'wrong agent', 'missing agent', 'invalid payload', 'unpublished'] as const)(
  'leaves the task open when the result file has %s',
  async fault => {
    const paseo = new FakePaseo();
    const home = fixture(paseo);
    try {
      const run = await home.launch();
      await home.disconnect();
      const result = {
        version: 1, kind: 'report',
        runId: fault === 'wrong run' ? randomUUID() : run.id,
        agentId: fault === 'missing agent' ? undefined : fault === 'wrong agent' ? randomUUID() : run.agentId,
        reportMarkdown: fault === 'invalid payload' ? '  ' : 'The brass hinge fits.',
      };
      const path = run.resultPath!;
      writeFileSync(path + '.tmp', JSON.stringify(result));
      const publishedAt = statSync(path + '.tmp').mtimeMs;
      if (fault !== 'unpublished') renameSync(path + '.tmp', path);
      paseo.emit(run.agentId, {
        status: 'awaiting-reply',
        completedBetween: {
          startedAt: new Date(publishedAt - 5_000).toISOString(),
          finishedAt: new Date(publishedAt + 5_000).toISOString(),
        },
      });
      await home.replayOpen('awaiting-reply');
    } finally {
      await home.close();
    }
  },
);
it('keeps a canceled run open after reconnect reports the agent idle with a sidecar', async () => {
  const paseo = new FakePaseo();
  const home = fixture(paseo);
  try {
    const run = await home.launch();
    writeFileSync(run.resultPath!, JSON.stringify({
      version: 1, kind: 'report', runId: run.id, agentId: run.agentId, reportMarkdown: 'Canceled output.',
    }));
    paseo.emit(run.agentId, {
      status: 'turn-ended', agentId: run.agentId, turnId: 'canceled', outcome: 'canceled', finalMessage: null,
    });
    await home.disconnect();
    const time = statSync(run.resultPath!).mtimeMs;
    paseo.emit(run.agentId, { status: 'awaiting-reply', completedBetween: {
      startedAt: new Date(time - 5_000).toISOString(), finishedAt: new Date(time + 5_000).toISOString(),
    } });
    await home.replayOpen('unfinished');
  } finally {
    await home.close();
  }
});

it.each(['hard-linked', 'oversized', 'invalid UTF-8'] as const)('leaves a task open with a %s sidecar', async fault => {
  const paseo = new FakePaseo();
  const home = fixture(paseo);
  try {
    const run = await home.launch();
    await home.disconnect();
    const result = JSON.stringify({
      version: 1, kind: 'report', runId: run.id, agentId: run.agentId, reportMarkdown: 'Valid report.',
    });
    const path = run.resultPath!;
    if (fault === 'hard-linked') {
      writeFileSync(path + '.original', result);
      linkSync(path + '.original', path);
    } else if (fault === 'oversized') {
      writeFileSync(path, result.padEnd(512_001));
    } else {
      writeFileSync(path, Buffer.from(result.replace('Valid report.', 'Valid \xff report.'), 'latin1'));
    }
    const time = statSync(path).mtimeMs;
    paseo.emit(run.agentId, { status: 'awaiting-reply', completedBetween: {
      startedAt: new Date(time - 5_000).toISOString(), finishedAt: new Date(time + 5_000).toISOString(),
    } });
    await home.replayOpen('awaiting-reply');
  } finally {
    await home.close();
  }
});
it.each([
  { publication: 'before the turn', offset: -1_000, accepted: false },
  { publication: 'at the start', offset: 0, accepted: true },
  { publication: 'during the turn', offset: 5_000, accepted: true },
  { publication: 'at completion', offset: 10_000, accepted: true },
  { publication: 'after completion', offset: 11_000, accepted: false },
])('recovers an offline sidecar published $publication according to the completed turn window', async ({ offset, accepted }) => {
  const paseo = new FakePaseo();
  const home = fixture(paseo);
  try {
    const run = await home.launch();
    await home.disconnect();
    writeFileSync(run.resultPath!, JSON.stringify({
      version: 1, kind: 'report', runId: run.id, agentId: run.agentId, reportMarkdown: 'Verified offline result.',
    }));
    const start = Date.parse('2026-11-30T12:00:00Z');
    const published = new Date(start + offset);
    utimesSync(run.resultPath!, published, published);
    paseo.emit(run.agentId, {
      status: 'awaiting-reply',
      completedBetween: {
        startedAt: new Date(start).toISOString(),
        finishedAt: new Date(start + 10_000).toISOString(),
      },
    });
    if (accepted) {
      for (let replay = 0; replay < 2; replay++) {
        await home.restart();
        expect(await home.pending()).toMatchObject([{ id: run.id, text: 'Verified offline result.', reviewedAt: null }]);
        expect(await home.task()).toMatchObject({ status: 'done', run: { id: run.id, status: 'completed' } });
      }
    } else {
      await home.replayOpen('awaiting-reply');
    }
  } finally {
    await home.close();
  }
});

it('keeps an explicit non-report turn open on reconnect even when a result file exists', async () => {
  const paseo = new FakePaseo();
  const home = fixture(paseo);
  try {
    const run = await home.launch();
    paseo.emit(run.agentId, { status: 'turn-succeeded', agentId: run.agentId, turnId: 'original-turn' });
    await home.disconnect();
    writeFileSync(run.resultPath!, JSON.stringify({
      version: 1, kind: 'report', runId: run.id, agentId: run.agentId, reportMarkdown: 'Unconfirmed hinge report.',
    }));
    paseo.emit(run.agentId, {
      status: 'turn-ended', agentId: run.agentId, turnId: 'original-turn',
      outcome: 'completed', finalMessage: 'The comparison still needs work.',
    });

    await home.replayOpen('awaiting-reply');
  } finally {
    await home.close();
  }
});

it('waits for dispatch when an unfinished AI run is actively recovering', async () => {
  const retryResponse = Promise.withResolvers<void>();
  const paseo = new class extends LostResponsePaseo {
    override async launch(intent: LaunchIntent) {
      const address = await super.launch(intent);
      await retryResponse.promise;
      return address;
    }
  }();
  const home = fixture(paseo);
  try {
    const run = await home.launch();
    paseo.emit(run.agentId, { status: 'unfinished' });
    await home.archive();
    await home.restart();
    expect(await home.task()).toMatchObject({ run: { status: 'unfinished' } });
    expect((await home.remove()).statusCode).toBe(409);
    retryResponse.resolve();
    await setImmediate();
    expect(await home.task()).toMatchObject({ run: { session: { nativeUrl: expect.any(String) } } });
    expect((await home.remove()).statusCode).toBe(204);
    await setImmediate();
    expect(paseo.archivedWorkspaces).toEqual([run.workspaceId]);
  } finally {
    retryResponse.resolve();
    await home.close();
  }
});

it.each(['directory', 'large valid report', 'no completion window', 'completed with no transcript', 'empty turn ID'] as const)(
  'handles a published result with %s',
  async scenario => {
    const paseo = new FakePaseo();
    const home = fixture(paseo);
    try {
      const run = await home.launch();
      const path = run.resultPath!;
      const text = scenario === 'large valid report' ? 'é'.repeat(40_000) : 'Verified hinge report.';
      const result = JSON.stringify({ version: 1, kind: 'report', runId: run.id, agentId: run.agentId, reportMarkdown: text });
      if (scenario === 'directory') mkdirSync(path);
      else writeFileSync(path, result);
      const time = statSync(path).mtimeMs;
      if (scenario === 'completed with no transcript' || scenario === 'empty turn ID') {
        paseo.emit(run.agentId, {
          status: 'turn-ended', agentId: run.agentId, turnId: scenario === 'empty turn ID' ? '' : 'completed',
          outcome: 'completed', finalMessage: null,
        });
      } else {
        paseo.emit(run.agentId, {
          status: 'awaiting-reply',
          ...(scenario !== 'no completion window' && { completedBetween: {
            startedAt: new Date(time - 5000).toISOString(),
            finishedAt: new Date(time + 5000).toISOString(),
          } }),
        });
      }
      if (scenario === 'large valid report' || scenario === 'completed with no transcript') {
        expect(await home.pending()).toMatchObject([{ id: run.id, text }]);
        expect(await home.task()).toMatchObject({ status: 'done', run: { status: 'completed' } });
      } else {
        await home.replayOpen('awaiting-reply');
      }
    } finally {
      await home.close();
    }
  },
);

it('unsubscribes after a report and releases outstanding observations when Home closes', async () => {
  const paseo = new class extends FakePaseo {
    subscriptions = new Set<string>();
    closes = 0;
    override async observe(...args: Parameters<FakePaseo['observe']>) {
      const stop = await super.observe(...args);
      const [{ agentId }] = args;
      this.subscriptions.add(agentId);
      return () => {
        this.subscriptions.delete(agentId);
        return stop();
      };
    }
    override async close() { this.closes++; }
  }();
  const home = fixture(paseo);
  try {
    const first = await home.launch();
    expect(paseo.subscriptions).toEqual(new Set([first.agentId]));
    paseo.emit(first.agentId, {
      status: 'turn-ended', agentId: first.agentId, turnId: 'done', outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, kind: 'report', runId: first.id, reportMarkdown: 'Use brass.' }),
    });
    expect(await home.pending()).toMatchObject([{ id: first.id, text: 'Use brass.' }]);
    expect(paseo.subscriptions.size).toBe(0);
    await home.launch();
    expect(paseo.subscriptions.size).toBe(1);
    await home.disconnect();
    expect(paseo.closes).toBe(1);
    expect(paseo.subscriptions.size).toBe(0);
  } finally {
    await home.close();
  }
});

it('resubscribes to the same dispatched run after observation is lost', async () => {
  const paseo = new class extends FakePaseo {
    loseSubscription?: () => void;
    subscriptions: string[] = [];
    override async observe(...args: Parameters<FakePaseo['observe']>) {
      const [run, , recovery] = args;
      this.loseSubscription = recovery?.subscriptionLost;
      this.subscriptions.push(run.agentId);
      return super.observe(...args);
    }
  }();
  const home = fixture(paseo);
  try {
    const run = await home.launch();
    expect(paseo.subscriptions).toEqual([run.agentId]);
    paseo.loseSubscription!();
    paseo.emit(run.agentId, { status: 'awaiting-permission' });
    expect(await home.task()).toMatchObject({ run: { status: 'running' } });

    expect((await home.retry()).statusCode).toBe(202);
    expect(await home.task()).toMatchObject({ run: { id: run.id, status: 'awaiting-permission' } });
    expect(paseo.launches).toHaveLength(1);
    expect(paseo.subscriptions).toEqual([run.agentId, run.agentId]);
  } finally {
    await home.close();
  }
});

it('ignores a report from a superseded run and saves the retried run’s result', async () => {
  const paseo = new FakePaseo();
  const home = fixture(paseo);
  try {
    const original = await home.launch();
    paseo.emit(original.agentId, {
      status: 'turn-ended', agentId: original.agentId, turnId: 'stopped', outcome: 'failed', finalMessage: null,
    });
    expect(await home.task()).toMatchObject({ run: { id: original.id, status: 'unfinished' } });
    expect((await home.retry()).statusCode).toBe(202);
    expect(paseo.launches).toHaveLength(2);
    const retried = paseo.launches[1];
    expect(retried.agentId).not.toBe(original.agentId);
    expect(retried.workspaceId).toBe(original.workspaceId);

    for (const [run, reportMarkdown] of [[original, 'Stale result.'], [retried, 'Verified replacement.']] as const) {
      paseo.emit(run.agentId, {
        status: 'turn-ended', agentId: run.agentId, turnId: 'result', outcome: 'completed',
        finalMessage: JSON.stringify({ version: 1, kind: 'report', runId: run.id, agentId: run.agentId, reportMarkdown }),
      });
      if (run === original) {
        expect(await home.pending()).toEqual([]);
        expect(await home.task()).toMatchObject({ status: 'open', run: { id: retried.id } });
      }
    }
    expect(await home.pending()).toMatchObject([{ id: retried.id, text: 'Verified replacement.' }]);
    expect(await home.task()).toMatchObject({ status: 'done', run: { id: retried.id, status: 'completed' } });
  } finally {
    await home.close();
  }
});

it('shares an in-flight dispatch when a user submits the same task again', async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const paseo = new class extends FakePaseo {
    override async launch(intent: LaunchIntent) {
      const address = await super.launch(intent);
      entered.resolve();
      await release.promise;
      return address;
    }
  }();
  const home = fixture(paseo);
  const launching = home.launch();
  try {
    await Promise.race([entered.promise, launching.then(() => { throw new Error('The task returned without dispatching'); })]);
    expect(await home.task()).toMatchObject({ run: { status: 'starting', session: null } });
    const retry = home.retry();
    await setImmediate();
    expect(paseo.launches).toHaveLength(1);
    release.resolve();
    const [run, response] = await Promise.all([launching, retry]);
    expect(response.statusCode).toBe(202);
    expect(await home.task()).toMatchObject({ run: { id: run.id, status: 'running', session: { nativeUrl: expect.any(String) } } });
    expect(paseo.launches).toHaveLength(1);
  } finally {
    release.resolve();
    await launching.catch(() => undefined);
    await home.close();
  }
});
