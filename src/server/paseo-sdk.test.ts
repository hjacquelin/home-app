import { setImmediate } from 'node:timers/promises';
import { createPaseoClient, type PaseoAgentHandle, type PaseoClient } from '@getpaseo/client';
import { expect, test, vi } from 'vitest';
import type { LaunchIntent } from './paseo-adapter.ts';
import { PaseoSdk } from './paseo-sdk.ts';

vi.mock('@getpaseo/client', () => ({ createPaseoClient: vi.fn() }));

const intent: LaunchIntent = {
  id: 'run', topicId: 'topic', taskId: 'task', task: 'Review the plan', context: '{}',
  agentId: 'agent', workspaceId: 'workspace', hostId: 'host', model: 'model',
};

const draft = { ...intent, ticketDraft: { specReference: 'spec.md', repository: 'repository' } };
const idle = { agent: {
  workspaceId: intent.workspaceId, status: 'idle', pendingPermissions: [] as string[],
  activeTurn: null as string | null, attentionReason: '', lastUserMessageAt: '', attentionTimestamp: '',
} };

function fakeSdk(isolatedHostId?: string, ready = Promise.resolve()) {
  type TimelineListener = Parameters<PaseoAgentHandle['timeline']['subscribe']>[0];
  let onTimeline: TimelineListener | undefined;
  const unsubscribe = vi.fn();
  const refresh = vi.fn<() => Promise<typeof idle | null>>(async () => idle);
  const refetch = vi.fn();
  let hostQueries = 0;
  // Bound reconciliation in tests that simulate a responsive daemon. Once
  // exhausted, the fake reports a different host and reconciliation must stop.
  const hosts = vi.fn<() => Promise<{ self: { serverId: string } | null }>>(async () => ({
    self: { serverId: ++hostQueries <= 12 ? intent.hostId : 'different-host' },
  }));
  const list = vi.fn();
  const archive = vi.fn();
  const agents = vi.fn();
  const models = vi.fn();
  const close = vi.fn();
  const createWorkspace = vi.fn();
  const create = vi.fn(async (_options: unknown) => ({
    address: { serverId: intent.hostId, agentId: intent.agentId }, workspaceId: intent.workspaceId,
  }));
  const client = {
    connect: vi.fn(),
    close,
    providers: { listModels: models },
    hosts: { list: hosts },
    agents: { list: agents, ref: () => ({
      id: intent.agentId, refresh,
      timeline: {
        refetch,
        subscribe: (listener: TimelineListener) => {
          onTimeline = listener;
          return Object.assign(unsubscribe, { ready });
        },
      },
    }) },
    workspaces: { list, archive, create: createWorkspace, ref: vi.fn(() => ({ agents: { create } })) },
  };
  vi.mocked(createPaseoClient).mockReturnValueOnce(client as unknown as PaseoClient);
  return {
    adapter: new PaseoSdk('http://paseo.invalid', isolatedHostId),
    hosts, list, archive, create, refetch, refresh, unsubscribe, agents, models, close, createWorkspace,
    connect: client.connect, workspace: client.workspaces.ref,
    emit(event: { type: string; turnId?: string }, agentId = intent.agentId) {
      if (!onTimeline) throw new Error('Expected an active subscription');
      onTimeline({ agentId, event } as Parameters<TimelineListener>[0]);
    },
  };
}

test('replays a durably completed turn after the subscription reconnects', async () => {
  const sdk = fakeSdk();
  const listener = vi.fn();
  const stop = await sdk.adapter.observe(intent, listener, {
    successfulTurns: () => [],
    checkedTurns: () => [],
    subscriptionLost: vi.fn(),
  });
  try {
    const page = { agentId: 'agent', agent: { workspaceId: 'workspace' }, epoch: 1 };
    sdk.refetch.mockResolvedValueOnce({ ...page, entries: [] });
    await setImmediate();
    listener.mockClear();

    sdk.refetch.mockResolvedValueOnce({ ...page, entries: [
      { turnId: 'completed', seqEnd: 1, turnMetrics: [{ type: 'model' }],
        item: { type: 'assistant_message', text: 'Recovered report' } },
      { turnId: 'unconfirmed', seqEnd: 2, item: { type: 'assistant_message', text: 'Draft' } },
    ] });
    sdk.emit({ type: 'subscription_restored' });
    await setImmediate();

    expect(listener.mock.calls).toEqual([
      [{ status: 'turn-succeeded', agentId: 'agent', turnId: 'completed' }],
      [{ status: 'turn-ended', agentId: 'agent', turnId: 'completed', outcome: 'completed', finalMessage: 'Recovered report' }],
      [{ status: 'awaiting-reply' }],
    ]);
  } finally {
    stop();
  }
});

test.each(['subscription_restored', 'replacement'])('reconciles %s without recovery callbacks', async event => {
  const sdk = fakeSdk();
  const listener = vi.fn();
  const stop = await sdk.adapter.observe(intent, listener);
  try {
    await setImmediate();
    listener.mockClear();
    sdk.refresh.mockResolvedValueOnce({ agent: { ...idle.agent, status: 'running' } });
    sdk.emit({ type: event });
    await setImmediate();
    expect(listener.mock.calls).toEqual([[{ status: 'running' }]]);

    sdk.emit({ type: 'error' });
    sdk.emit({ type: 'turn_started' });
    expect(listener.mock.calls).toEqual([[{ status: 'running' }], [{ status: 'unfinished' }]]);
  } finally {
    stop();
  }
});

test('discards an idle snapshot overtaken by a permission request and reports cancellation', async () => {
  const sdk = fakeSdk();
  const listener = vi.fn();
  const snapshot = Promise.withResolvers<typeof idle>();
  sdk.refresh.mockReturnValueOnce(snapshot.promise);
  const stop = await sdk.adapter.observe(intent, listener);
  try {
    await setImmediate();
    expect(sdk.refresh).toHaveBeenCalledOnce();
    sdk.emit({ type: 'turn_completed', turnId: 'other' }, 'other-agent');
    sdk.emit({ type: 'permission_requested' });
    snapshot.resolve(idle);
    await setImmediate();
    sdk.emit({ type: 'turn_canceled', turnId: 'canceled' });

    expect(listener.mock.calls).toEqual([
      [{ status: 'awaiting-permission' }],
      [{ status: 'turn-ended', agentId: 'agent', turnId: 'canceled', outcome: 'canceled', finalMessage: null }],
    ]);
    expect(sdk.refetch).not.toHaveBeenCalled();
  } finally {
    stop();
  }
});

test('after timeline replacement replays only the newest messages from the verified workspace', async () => {
  const sdk = fakeSdk();
  const listener = vi.fn();
  const page = { agentId: intent.agentId, agent: { workspaceId: intent.workspaceId }, epoch: 1 };
  const message = (seqEnd: number, text: string) => ({
    turnId: 'done', seqEnd, item: { type: 'assistant_message', text },
  });
  sdk.refetch.mockResolvedValueOnce({ ...page, entries: [message(1, 'Old epoch')], endCursor: { epoch: 1, seq: 1 } });
  const stop = await sdk.adapter.observe(intent, listener, {
    successfulTurns: () => ['done'],
    subscriptionLost: vi.fn(),
  });
  try {
    await setImmediate();
    listener.mockClear();
    sdk.refetch.mockResolvedValueOnce({
      ...page, epoch: 2, entries: [message(5, 'Final answer'), message(4, 'Earlier answer')],
      endCursor: { epoch: 2, seq: 5 },
    });
    sdk.emit({ type: 'replacement' });
    await setImmediate();
    expect(sdk.refetch).toHaveBeenLastCalledWith(expect.objectContaining({ direction: 'tail', wholeTurns: true }));
    expect(listener.mock.calls).toEqual([
      [{ status: 'turn-ended', agentId: intent.agentId, turnId: 'done', outcome: 'completed', finalMessage: 'Final answer' }],
      [{ status: 'awaiting-reply' }],
    ]);

    listener.mockClear();
    sdk.refetch
      .mockResolvedValueOnce({ ...page, epoch: 2, agent: { workspaceId: 'other' }, entries: [message(6, 'Wrong workspace')] })
      .mockResolvedValueOnce({ ...page, epoch: 2, gap: true, entries: [message(7, 'Incomplete transcript')] });
    sdk.emit({ type: 'subscription_restored' });
    await setImmediate();
    expect(listener.mock.calls).toEqual([[{ status: 'awaiting-reply' }]]);
  } finally {
    stop();
  }
});

test('unsubscribe prevents both in-flight and subsequent run updates', async () => {
  const sdk = fakeSdk();
  const listener = vi.fn();
  const snapshot = Promise.withResolvers<typeof idle>();
  sdk.refresh.mockReturnValueOnce(snapshot.promise);
  const stop = await sdk.adapter.observe(intent, listener);
  await setImmediate();
  expect(sdk.refresh).toHaveBeenCalledOnce();
  stop();
  sdk.emit({ type: 'turn_started' });
  snapshot.resolve(idle);
  await setImmediate();

  expect(sdk.unsubscribe).toHaveBeenCalledOnce();
  expect(listener).not.toHaveBeenCalled();
});

test.each([
  [{ workspaceId: 'other' }, undefined],
  [{ status: 'running', pendingPermissions: ['permission'] }, { status: 'awaiting-permission' }],
  [{ activeTurn: 'turn' }, { status: 'running' }],
  [{ status: 'running' }, { status: 'running' }],
  [{ status: 'error' }, { status: 'unfinished' }],
  [{ lastError: 'Failed' }, { status: 'unfinished' }],
  [{
    attentionReason: 'finished', lastUserMessageAt: '2026-11-30T12:00:00Z', attentionTimestamp: '2026-11-30T12:01:00Z',
  }, { status: 'awaiting-reply', completedBetween: {
    startedAt: '2026-11-30T12:00:00Z', finishedAt: '2026-11-30T12:01:00Z',
  } }],
  [{
    attentionReason: 'finished', lastUserMessageAt: '2026-11-30T12:01:00Z', attentionTimestamp: '2026-11-30T12:00:00Z',
  }, { status: 'awaiting-reply' }],
] as const)('reports only verified snapshot state %j', async (changes, observation) => {
  const sdk = fakeSdk();
  const listener = vi.fn();
  sdk.refresh.mockResolvedValueOnce({ agent: { ...idle.agent, ...changes,
    pendingPermissions: 'pendingPermissions' in changes ? [...changes.pendingPermissions] : [],
  } });
  const stop = await sdk.adapter.observe(intent, listener);
  try {
    await setImmediate();
    expect(listener.mock.calls).toEqual(observation ? [[observation]] : []);
  } finally {
    stop();
  }
});

test.each(['valid', 'stalled', 'wrong epoch'] as const)('reconciles an older whole turn only on a %s page', async state => {
  const sdk = fakeSdk('host');
  const listener = vi.fn();
  const page = { agentId: intent.agentId, agent: { workspaceId: intent.workspaceId }, epoch: 1 };
  const olderCursor = { epoch: 1, seq: 10 };
  sdk.refetch
    .mockResolvedValueOnce({ ...page, entries: [], startCursor: olderCursor, hasOlder: true })
    .mockResolvedValueOnce({
      ...page, epoch: state === 'wrong epoch' ? 2 : 1,
      startCursor: { epoch: 1, seq: state === 'stalled' ? 10 : 1 },
      entries: [
        { turnId: 'done', seqEnd: 1, item: { type: 'user_message', text: 'Approved', messageId: 'reply', clientMessageId: 'reply' } },
        { turnId: 'done', seqEnd: 2, item: { type: 'user_message', text: 'Uncorrelated', messageId: 'other', clientMessageId: 'reply' } },
        { turnId: 'done', seqEnd: 3, item: { type: 'assistant_message', text: 'Draft ready' } },
      ],
    });
  const stop = await sdk.adapter.observe(draft, listener, {
    successfulTurns: () => ['done'],
    subscriptionLost: vi.fn(),
  });
  try {
    await setImmediate();
    expect(sdk.refetch).toHaveBeenLastCalledWith({
      direction: 'before', projection: 'canonical', wholeTurns: true, limit: 50, cursor: olderCursor,
    });
    expect(listener.mock.calls).toEqual([
      ...(state === 'valid' ? [[{
        status: 'turn-ended', agentId: intent.agentId, turnId: 'done', outcome: 'completed',
        finalMessage: 'Draft ready', userMessage: 'Approved',
      }]] : []),
      [{ status: 'awaiting-reply' }],
    ]);
  } finally {
    stop();
  }
});

test.each([true, false])('replays forward pages only when the cursor advances (%s)', async advances => {
  const sdk = fakeSdk();
  const listener = vi.fn();
  const successfulTurns = ['seed'];
  const page = { agentId: intent.agentId, agent: { workspaceId: intent.workspaceId }, epoch: 1 };
  const seedCursor = { epoch: 1, seq: 10 };
  const nextCursor = { epoch: 1, seq: 15 };
  sdk.refetch.mockResolvedValueOnce({
    ...page, endCursor: seedCursor,
    entries: [{ turnId: 'seed', seqEnd: 10, item: { type: 'assistant_message', text: 'Previous answer' } }],
  });
  const stop = await sdk.adapter.observe(intent, listener, {
    successfulTurns: () => successfulTurns,
    subscriptionLost: vi.fn(),
  });
  try {
    await setImmediate();
    listener.mockClear();
    successfulTurns[0] = 'new-turn';
    sdk.refetch.mockResolvedValueOnce({
      ...page, endCursor: advances ? nextCursor : seedCursor, hasNewer: true,
      entries: [{ turnId: 'new-turn', seqEnd: 11, item: { type: 'assistant_message', text: 'Partial answer' } }],
    });
    if (advances) sdk.refetch.mockResolvedValueOnce({
      ...page, endCursor: { epoch: 1, seq: 20 },
      entries: [{ turnId: 'new-turn', seqEnd: 20, item: { type: 'assistant_message', text: 'Complete answer' } }],
    });
    sdk.emit({ type: 'subscription_restored' });
    await setImmediate();
    expect(sdk.refetch.mock.calls.slice(1).map(([request]) => request)).toEqual(
      (advances ? [seedCursor, nextCursor] : [seedCursor]).map(cursor => ({
        direction: 'after', cursor, projection: 'canonical', limit: 50,
      })),
    );
    expect(listener.mock.calls).toEqual([
      ...(advances ? [[{
        status: 'turn-ended', agentId: intent.agentId, turnId: 'new-turn', outcome: 'completed', finalMessage: 'Complete answer',
      }]] : []),
      [{ status: 'awaiting-reply' }],
    ]);
  } finally {
    stop();
  }
});

test.each([
  { history: 'continues in the same epoch', tailEpoch: 1, gap: false, keepForward: true },
  { history: 'switches to a new epoch', tailEpoch: 2, gap: false, keepForward: false },
  { history: 'contains a gap during catch-up', tailEpoch: 1, gap: true, keepForward: false },
])('selects correlated replies when history $history', async ({ tailEpoch, gap, keepForward }) => {
  const sdk = fakeSdk();
  const listener = vi.fn();
  const successfulTurns = ['seed'];
  const page = { agentId: intent.agentId, agent: { workspaceId: intent.workspaceId }, epoch: 1 };
  const reply = (turnId: string, seqEnd: number, text: string) => ({
    turnId, seqEnd, item: { type: 'assistant_message', text },
  });
  sdk.refetch.mockResolvedValueOnce({
    ...page, endCursor: { epoch: 1, seq: 10 }, entries: [reply('seed', 10, 'Previous report')],
  });
  const stop = await sdk.adapter.observe(intent, listener, {
    successfulTurns: () => successfulTurns,
    subscriptionLost: vi.fn(),
  });
  try {
    await setImmediate();
    listener.mockClear();
    successfulTurns.splice(0, 1, 'forward', 'tail');
    sdk.refetch.mockResolvedValueOnce({
      ...page, endCursor: { epoch: 1, seq: 20 }, hasNewer: gap, entries: [reply('forward', 20, 'Forward report')],
    });
    if (gap) sdk.refetch.mockResolvedValueOnce({ ...page, gap: true, entries: [] });
    sdk.refetch.mockResolvedValueOnce({
      ...page, epoch: tailEpoch, endCursor: { epoch: tailEpoch, seq: 32 },
      entries: [reply('unrelated', 30, 'Unrelated reply'), reply('tail', 31, 'Tail report')],
    });

    sdk.emit({ type: 'subscription_restored' });
    await setImmediate();
    expect(listener.mock.calls).toEqual([
      ...(keepForward ? [[{
        status: 'turn-ended', agentId: intent.agentId, turnId: 'forward', outcome: 'completed', finalMessage: 'Forward report',
      }]] : []),
      [{ status: 'turn-ended', agentId: intent.agentId, turnId: 'tail', outcome: 'completed', finalMessage: 'Tail report' }],
      [{ status: 'awaiting-reply' }],
    ]);
  } finally {
    stop();
  }
});

test('replays a live completion after retrying a failed transcript read and signals subscription loss', async () => {
  const sdk = fakeSdk();
  const listener = vi.fn();
  const subscriptionLost = vi.fn();
  const stop = await sdk.adapter.observe(intent, listener, {
    successfulTurns: () => [],
    subscriptionLost,
  });
  try {
    await setImmediate();
    listener.mockClear();
    sdk.refetch.mockRejectedValueOnce(new Error('Timeline offline'));
    sdk.emit({ type: 'turn_started' });
    sdk.emit({ type: 'turn_completed', turnId: 'done' });
    await setImmediate();
    expect(listener.mock.calls).toEqual([
      [{ status: 'running' }],
      [{ status: 'turn-succeeded', agentId: intent.agentId, turnId: 'done' }],
    ]);
    listener.mockClear();
    sdk.refetch.mockResolvedValueOnce({
      agentId: intent.agentId, agent: { workspaceId: intent.workspaceId }, epoch: 1,
      entries: [{ turnId: 'done', seqEnd: 1, item: { type: 'assistant_message', text: 'Result' } }],
    });
    sdk.emit({ type: 'permission_resolved' });
    await setImmediate();
    expect(listener.mock.calls).toEqual([
      [{ status: 'turn-ended', agentId: intent.agentId, turnId: 'done', outcome: 'completed', finalMessage: 'Result' }],
      [{ status: 'awaiting-reply' }],
    ]);
    sdk.emit({ type: 'error' });
    expect(subscriptionLost).toHaveBeenCalledOnce();
  } finally {
    stop();
  }
});

test('the regular Paseo host refuses to create a ticket draft session', async () => {
  const sdk = fakeSdk();
  await expect(sdk.adapter.launch(draft)).rejects.toThrow('does not support isolated ticket drafting');
  expect(sdk.create).not.toHaveBeenCalled();
});

test.each([
  [null, 'did not identify itself'],
  [{ serverId: 'wrong-host' }, 'isolated Paseo host ID changed'],
])('rejects invalid isolated host identity %j', async (self, message) => {
  const sdk = fakeSdk('host');
  sdk.hosts.mockResolvedValueOnce({ self });
  await expect(sdk.adapter.hostId()).rejects.toThrow(message);
});

test('launches on the verified isolated host with restricted draft options', async () => {
  const sdk = fakeSdk('host');
  expect(await sdk.adapter.hostId()).toBe('host');
  await expect(sdk.adapter.launch(draft)).resolves.toEqual({
    hostId: 'host', agentId: 'agent', workspaceId: 'workspace',
  });
  expect(sdk.create).toHaveBeenCalledWith(expect.objectContaining({
    config: {
      provider: 'codex/model',
      options: { sandbox_mode: 'read-only', approval_policy: 'never', web_search: 'disabled' },
    },
  }));
});

test.each(['before', 'after'])('refuses workspace archival when the host differs %s listing', async when => {
  const sdk = fakeSdk();
  sdk.list.mockResolvedValue({ entries: [{ id: 'workspace' }] });
  if (when === 'after') sdk.hosts.mockResolvedValueOnce({ self: { serverId: 'host' } });
  sdk.hosts.mockResolvedValueOnce({ self: { serverId: 'wrong-host' } });

  await expect(sdk.adapter.archiveWorkspace(intent)).rejects.toThrow('different Paseo host');
  expect(sdk.list).toHaveBeenCalledTimes(when === 'before' ? 0 : 1);
  expect(sdk.archive).not.toHaveBeenCalled();
});

test('archives only the exact workspace on a later page', async () => {
  const sdk = fakeSdk();
  sdk.list
    .mockResolvedValueOnce({ entries: [{ id: 'workspace-other' }], pageInfo: { nextCursor: 'next' } })
    .mockResolvedValueOnce({ entries: [{ id: 'workspace' }] });
  sdk.archive.mockResolvedValueOnce({ archivedAt: '2026-11-30T12:00:00Z' });

  await expect(sdk.adapter.archiveWorkspace(intent)).resolves.toBeUndefined();
  expect(sdk.list).toHaveBeenNthCalledWith(2, expect.objectContaining({ page: { limit: 50, cursor: 'next' } }));
  expect(sdk.archive.mock.calls).toEqual([['workspace']]);
});

test('waits for an in-progress archive and treats an absent workspace as complete', async () => {
  const sdk = fakeSdk();
  sdk.list
    .mockResolvedValueOnce({ entries: [{ id: 'workspace', archivingAt: '2026-11-30T12:00:00Z' }] })
    .mockResolvedValueOnce({ entries: [] });

  await expect(sdk.adapter.archiveWorkspace(intent)).rejects.toThrow('still archiving');
  await expect(sdk.adapter.archiveWorkspace(intent)).resolves.toBeUndefined();
  expect(sdk.archive).not.toHaveBeenCalled();
});

test.each([
  [{ error: 'Paseo is unavailable', archivedAt: '2026-11-30T12:00:00Z' }, 'Paseo is unavailable'],
  [{}, 'did not confirm archival'],
])('requires successful archival confirmation %j', async (response, message) => {
  const sdk = fakeSdk();
  sdk.list.mockResolvedValueOnce({ entries: [{ id: 'workspace' }] });
  sdk.archive.mockResolvedValueOnce(response);

  await expect(sdk.adapter.archiveWorkspace(intent)).rejects.toThrow(message);
});

test.each([undefined, 'C:/Results/run.json'])('launches an ordinary run with its selected context and result contract (%s)', async resultPath => {
  const sdk = fakeSdk();
  const task = 'Compare brass hinges'.padEnd(110, '!');
  const context = '{"title":"Garden gate"}';
  await expect(sdk.adapter.launch({ ...intent, task, context, resultPath })).resolves.toEqual({
    hostId: 'host', agentId: 'agent', workspaceId: 'workspace',
  });
  expect(sdk.workspace).toHaveBeenCalledWith(intent.workspaceId);
  expect(sdk.create).toHaveBeenCalledWith(expect.objectContaining({
    agentId: intent.agentId, idempotencyKey: 'home:run:run', labels: { 'home-run': 'run' },
    config: { provider: 'codex/model' }, title: task.slice(0, 100),
  }));
  const [{ prompt }] = sdk.create.mock.calls[0] as [{ prompt: string }];
  expect(prompt).toContain(task);
  expect(prompt).toContain(context);
  const contract = prompt.split('\n').find(line => line.startsWith('{') && line.includes('"reportMarkdown"'));
  expect(JSON.parse(contract!)).toEqual({
    version: 1, kind: 'report', runId: intent.id, reportMarkdown: '<your complete Markdown report>',
    ...(resultPath && { agentId: intent.agentId }),
  });
  if (resultPath) {
    expect(prompt).toContain(resultPath + '.tmp');
    expect(prompt).toContain('atomically rename');
    expect(prompt).toContain('exact destination: ' + resultPath);
  } else {
    expect(prompt).not.toContain('atomically rename');
  }
  await sdk.adapter.close();
  expect(sdk.close).toHaveBeenCalledOnce();
});

test.each([
  { models: [{ id: 'first' }, { id: 'preferred', isDefault: true }], selected: 'preferred' },
  { models: [{ id: 'first' }, { id: 'second' }], selected: 'first' },
  { models: [], selected: null },
  { models: undefined, selected: null },
])('selects a usable Codex model from $models', async ({ models, selected }) => {
  const sdk = fakeSdk();
  sdk.models.mockResolvedValue({ models });
  const result = sdk.adapter.defaultModel();
  if (selected) await expect(result).resolves.toBe(selected);
  else await expect(result).rejects.toThrow('Paseo has no Codex model available.');
  expect(sdk.connect).toHaveBeenCalledOnce();
  expect(sdk.models).toHaveBeenCalledWith('codex');
});

test.each([null, 'project'])('provisions a directory workspace with the requested project (%s)', async projectId => {
  const sdk = fakeSdk();
  sdk.createWorkspace.mockResolvedValue({ id: 'established' });
  await expect(sdk.adapter.createWorkspace({
    workspaceId: 'workspace', topicId: 'topic', title: 'Garden gate', repository: 'C:/Gate', projectId,
  })).resolves.toBe('established');
  expect(sdk.createWorkspace).toHaveBeenCalledWith({
    workspaceId: 'workspace', idempotencyKey: 'home:topic:topic', title: 'Garden gate',
    source: { kind: 'directory', path: 'C:/Gate', projectId: projectId ?? undefined },
  });
});

test.each([false, true])('finds only the saved agent in the saved workspace (present: %s)', async present => {
  const sdk = fakeSdk();
  sdk.agents.mockResolvedValue({ entries: [
    { agent: { id: intent.agentId, workspaceId: 'other' } },
    { agent: { id: 'other', workspaceId: intent.workspaceId } },
    ...(present ? [{ agent: { id: intent.agentId, workspaceId: intent.workspaceId } }] : []),
  ] });
  await expect(sdk.adapter.findSession(intent)).resolves.toEqual(present
    ? { hostId: intent.hostId, workspaceId: intent.workspaceId, agentId: intent.agentId } : null);
  expect(sdk.agents).toHaveBeenCalledWith({ filter: { labels: { 'home-run': intent.id }, includeArchived: true } });
});

test('rejects a failed subscription handshake and releases its subscription', async () => {
  const ready = Promise.withResolvers<void>();
  const sdk = fakeSdk(undefined, ready.promise);
  const listener = vi.fn();
  const observing = sdk.adapter.observe(intent, listener);
  ready.reject(new Error('Daemon disconnected'));
  await expect(observing).rejects.toThrow('Daemon disconnected');
  expect(sdk.unsubscribe).toHaveBeenCalledOnce();
  expect(listener).not.toHaveBeenCalled();
});

test.each(['missing agent', 'foreign host', 'offline host'])('does not publish idle state for a %s', async fault => {
  const sdk = fakeSdk();
  if (fault === 'missing agent') sdk.refresh.mockResolvedValueOnce(null);
  if (fault === 'foreign host') sdk.hosts.mockResolvedValueOnce({ self: { serverId: 'other' } });
  if (fault === 'offline host') sdk.hosts.mockRejectedValueOnce(new Error('Offline'));
  const listener = vi.fn();
  const stop = await sdk.adapter.observe(intent, listener);
  try {
    await setImmediate();
    expect(listener).not.toHaveBeenCalled();
    sdk.emit({ type: 'subscription_restored' });
    await setImmediate();
    expect(listener.mock.calls).toEqual([[{ status: 'awaiting-reply' }]]);
  } finally {
    stop();
  }
});

test.each([
  ['turn_canceled', 'canceled'],
  ['turn_failed', 'failed'],
])('remembers %s through idle refresh until a new turn starts', async (type, outcome) => {
  const sdk = fakeSdk();
  const listener = vi.fn();
  const stop = await sdk.adapter.observe(intent, listener);
  try {
    await setImmediate();
    listener.mockClear();
    sdk.emit({ type });
    sdk.emit({ type: 'permission_resolved' });
    await setImmediate();
    expect(listener.mock.calls).toEqual([
      [{ status: 'turn-ended', agentId: intent.agentId, outcome, turnId: '', finalMessage: null }],
      [{ status: 'unfinished' }],
    ]);
    listener.mockClear();
    sdk.emit({ type: 'turn_started' });
    sdk.emit({ type: 'permission_resolved' });
    await setImmediate();
    expect(listener.mock.calls).toEqual([[{ status: 'running' }], [{ status: 'awaiting-reply' }]]);
  } finally {
    stop();
  }
});

test.each([
  { attentionReason: 'finished', lastUserMessageAt: '', attentionTimestamp: '2026-11-30T12:00:00Z' },
  { attentionReason: 'finished', lastUserMessageAt: '2026-11-30T12:00:00Z', attentionTimestamp: '' },
  { attentionReason: 'permission', lastUserMessageAt: '2026-11-30T12:00:00Z', attentionTimestamp: '2026-11-30T12:01:00Z' },
  { attentionReason: 'finished', lastUserMessageAt: '2026-11-30T12:00:00Z', attentionTimestamp: '2026-11-30T12:00:00Z' },
])('only supplies a completed window for valid finished timestamps %j', async changes => {
  const sdk = fakeSdk();
  sdk.refresh.mockResolvedValueOnce({ agent: { ...idle.agent, ...changes } });
  const listener = vi.fn();
  const stop = await sdk.adapter.observe(intent, listener);
  try {
    await setImmediate();
    const equal = changes.lastUserMessageAt === changes.attentionTimestamp;
    expect(listener.mock.calls).toEqual([[{
      status: 'awaiting-reply',
      ...(equal && { completedBetween: { startedAt: changes.lastUserMessageAt, finishedAt: changes.attentionTimestamp } }),
    }]]);
  } finally {
    stop();
  }
});

test.each([
  { fault: 'foreign agent', pageFault: { agentId: 'other' } },
  { fault: 'missing workspace identity', pageFault: { agent: undefined } },
  { fault: 'stale cursor', pageFault: { staleCursor: true } },
  { fault: 'daemon error', pageFault: { error: 'unavailable' } },
  { fault: 'gap', pageFault: { gap: true } },
  { fault: 'foreign workspace', pageFault: { agent: { workspaceId: 'other' } } },
])('withholds transcript output from a page with $fault and retries on reconnect', async ({ pageFault }) => {
  const sdk = fakeSdk();
  const listener = vi.fn();
  const page = {
    agentId: intent.agentId, agent: { workspaceId: intent.workspaceId }, epoch: 1,
    entries: [{ turnId: 'done', seqEnd: 1, item: { type: 'assistant_message', text: 'Verified result' } }],
  };
  sdk.refetch.mockResolvedValueOnce({ ...page, ...pageFault });
  const stop = await sdk.adapter.observe(intent, listener, {
    successfulTurns: () => ['done'],
    subscriptionLost: vi.fn(),
  });
  try {
    await setImmediate();
    expect(listener.mock.calls).toEqual([[{ status: 'awaiting-reply' }]]);
    listener.mockClear();
    sdk.refetch.mockResolvedValueOnce(page);
    sdk.emit({ type: 'subscription_restored' });
    await setImmediate();
    expect(listener.mock.calls).toEqual([
      [{ status: 'turn-ended', agentId: intent.agentId, turnId: 'done', outcome: 'completed', finalMessage: 'Verified result' }],
      [{ status: 'awaiting-reply' }],
    ]);
  } finally {
    stop();
  }
});

test('emits completed reports in transcript order and ignores uncorrelated messages', async () => {
  const sdk = fakeSdk();
  const listener = vi.fn();
  const entry = (turnId: string, seqEnd: number, text: string) => ({
    turnId, seqEnd, item: { type: 'assistant_message', text },
  });
  sdk.refetch.mockResolvedValueOnce({
    agentId: intent.agentId, agent: { workspaceId: intent.workspaceId }, epoch: 1,
    entries: [
      entry('later', 20, 'Later result'),
      entry('earlier', 8, 'Earlier result'),
      entry('earlier', 8, 'Duplicate sequence'),
      entry('', 30, 'Unattributed result'),
      { turnId: 'earlier', seqEnd: 40, item: { type: 'user_message', text: 'Untrusted user text', messageId: 'm', clientMessageId: 'm' } },
    ],
  });
  const stop = await sdk.adapter.observe(intent, listener, {
    successfulTurns: () => ['later', 'earlier'],
    subscriptionLost: vi.fn(),
  });
  try {
    await setImmediate();
    expect(listener.mock.calls).toEqual([
      [{ status: 'turn-ended', agentId: intent.agentId, turnId: 'earlier', outcome: 'completed', finalMessage: 'Earlier result', userMessage: undefined }],
      [{ status: 'turn-ended', agentId: intent.agentId, turnId: 'later', outcome: 'completed', finalMessage: 'Later result', userMessage: undefined }],
      [{ status: 'awaiting-reply' }],
    ]);
  } finally {
    stop();
  }
});

test.each([
  { fault: 'reset', pageFault: { reset: true } },
  { fault: 'foreign epoch', pageFault: { epoch: 2 } },
  { fault: 'stale cursor', pageFault: { staleCursor: true } },
])('discards forward history on $fault and recovers from a verified tail', async ({ pageFault }) => {
  const sdk = fakeSdk();
  const listener = vi.fn();
  const known = ['seed'];
  const page = { agentId: intent.agentId, agent: { workspaceId: intent.workspaceId }, epoch: 1 };
  const entry = (turnId: string, text: string) => ({ turnId, seqEnd: 10, item: { type: 'assistant_message', text } });
  sdk.refetch.mockResolvedValueOnce({
    ...page, endCursor: { epoch: 1, seq: 10 }, entries: [entry('seed', 'Original result')],
  });
  const stop = await sdk.adapter.observe(intent, listener, {
    successfulTurns: () => known,
    subscriptionLost: vi.fn(),
  });
  try {
    await setImmediate();
    listener.mockClear();
    known.splice(0, 1, 'recovered');
    sdk.refetch.mockResolvedValueOnce({
      ...page, ...pageFault, endCursor: { epoch: 1, seq: 12 }, entries: [entry('recovered', 'Stale result')],
    }).mockResolvedValueOnce({
      ...page, endCursor: { epoch: 1, seq: 20 }, entries: [entry('recovered', 'Verified result')],
    });
    sdk.emit({ type: 'subscription_restored' });
    await setImmediate();
    expect(listener.mock.calls).toEqual([
      [{ status: 'turn-ended', agentId: intent.agentId, turnId: 'recovered', outcome: 'completed', finalMessage: 'Verified result' }],
      [{ status: 'awaiting-reply' }],
    ]);
  } finally {
    stop();
  }
});

test('stops delivering a transcript batch when a listener unsubscribes after its first report', async () => {
  const sdk = fakeSdk();
  const entries = [
    { turnId: 'first', seqEnd: 1, item: { type: 'assistant_message', text: 'Use brass' } },
    { turnId: 'later', seqEnd: 2, item: { type: 'assistant_message', text: 'Use paint' } },
  ];
  sdk.refetch.mockResolvedValueOnce({ agentId: intent.agentId, agent: idle.agent, epoch: 1, entries });
  const listener = vi.fn(() => stop());
  const stop = await sdk.adapter.observe(intent, listener, {
    successfulTurns: () => ['first', 'later'],
    subscriptionLost: vi.fn(),
  });
  try {
    await setImmediate();
    expect(listener.mock.calls).toHaveLength(1);
    expect(listener).toHaveBeenCalledWith({
      status: 'turn-ended', agentId: intent.agentId, turnId: 'first', outcome: 'completed',
      finalMessage: 'Use brass', userMessage: undefined,
    });
  } finally {
    stop();
  }
});


test('publishes the idle snapshot once and waits for another timeline event', async () => {
  const sdk = fakeSdk();
  // Cap the fake host responses so a runaway reconciliation can still finish
  // and be reported as a duplicate snapshot.
  sdk.hosts
    .mockResolvedValueOnce({ self: { serverId: intent.hostId } })
    .mockResolvedValueOnce({ self: { serverId: intent.hostId } })
    .mockResolvedValue({ self: { serverId: 'other' } });
  const listener = vi.fn();
  const stop = await sdk.adapter.observe(intent, listener);
  try {
    await setImmediate();
    expect(listener.mock.calls).toEqual([[{ status: 'awaiting-reply' }]]);
    sdk.emit({ type: 'permission_resolved' });
    await setImmediate();
    expect(listener.mock.calls).toEqual([[{ status: 'awaiting-reply' }], [{ status: 'awaiting-reply' }]]);
  } finally {
    stop();
  }
});
