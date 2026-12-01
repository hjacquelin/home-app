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
const idle = { agent: { workspaceId: intent.workspaceId, status: 'idle', pendingPermissions: [] } };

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
