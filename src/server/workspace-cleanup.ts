import type { FastifyInstance } from 'fastify';
import type { PaseoAdapter, WorkspaceAddress } from './paseo-adapter.ts';
import type { WorkspaceCleanupStore } from './workspace-cleanup-store.ts';

export function registerWorkspaceCleanup(
  app: FastifyInstance, store: WorkspaceCleanupStore, adapters: PaseoAdapter[],
) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let inFlight: Promise<unknown> | undefined;
  let stopping = false;

  app.get('/api/library/pending-workspace-cleanup', () => ({ pending: store.pending().length }));

  async function archive(paseo: PaseoAdapter, address: WorkspaceAddress) {
    try {
      await paseo.archiveWorkspace(address);
      if (!stopping) store.complete(address);
    } catch (error) {
      if (!stopping) app.log.warn({ err: error, ...address }, 'Paseo workspace cleanup will be retried');
    }
  }

  function retry() {
    if (stopping || inFlight || adapters.length === 0) return;
    const pending = store.pending();
    if (!pending.length) return;

    const claimedHosts = new Set<string>();
    inFlight = Promise.all(adapters.map(async paseo => {
      try {
        const hostId = await paseo.hostId();
        if (claimedHosts.has(hostId)) return;
        claimedHosts.add(hostId);
        for (const address of pending) {
          if (stopping) return;
          if (address.hostId !== hostId) continue;
          await archive(paseo, address);
        }
      } catch (error) {
        if (!stopping) app.log.warn({ err: error }, 'Paseo is unavailable for workspace cleanup');
      }
    })).finally(() => { inFlight = undefined; });
  }

  app.addHook('onReady', async () => {
    retry();
    if (adapters.length) timer = setInterval(retry, 2_000).unref();
  });

  return {
    retry,
    stop() {
      stopping = true;
      clearInterval(timer);
    },
  };
}
