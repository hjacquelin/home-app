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

function fakeSdk(isolatedHostId?: string) {
  type TimelineListener = Parameters<PaseoAgentHandle['timeline']['subscribe']>[0];
  let onTimeline: TimelineListener | undefined;
  const unsubscribe = vi.fn();
  const refresh = vi.fn(async () => idle);
  const refetch = vi.fn();
  const hosts = vi.fn(async () => ({ self: { serverId: intent.hostId } as { serverId: string } | null }));
  const list = vi.fn();
  const archive = vi.fn();
  const create = vi.fn(async (_options: unknown) => ({
    address: { serverId: intent.hostId, agentId: intent.agentId }, workspaceId: intent.workspaceId,
  }));
  const client = {
    connect: vi.fn(),
    hosts: { list: hosts },
    agents: { ref: () => ({
      id: intent.agentId, refresh,
      timeline: {
        refetch,
        subscribe: (listener: TimelineListener) => {
          onTimeline = listener;
          return Object.assign(unsubscribe, { ready: Promise.resolve() });
        },
      },
    }) },
    workspaces: { list, archive, ref: () => ({ agents: { create } }) },
  };
  vi.mocked(createPaseoClient).mockReturnValueOnce(client as unknown as PaseoClient);
  return {
    adapter: new PaseoSdk('http://paseo.invalid', isolatedHostId),
    hosts, list, archive, create, refetch, refresh, unsubscribe,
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
