import type { FastifyInstance } from 'fastify';
import { reportText } from '../domain/report.ts';
import type { RecoverableRun } from './ai-store.ts';
import type { LaunchIntent, PaseoAdapter, RunObservation, SessionAddress } from './paseo-adapter.ts';
import { prepareResultDirectory, publishedReport } from './paseo-result-file.ts';
import type { WorkflowStore } from './workflow-store.ts';

export interface AiOptions {
  paseo: PaseoAdapter;
  repository: string;
  projectId?: string;
  model?: string;
  resultDirectory?: string;
}

function sameSession(intent: LaunchIntent, address: SessionAddress | null): boolean {
  return address?.hostId === intent.hostId && address.agentId === intent.agentId && address.workspaceId === intent.workspaceId;
}

export function registerAiRuns(app: FastifyInstance, store: WorkflowStore, now: () => Date, config?: AiOptions) {
  const observers = new Map<string, () => void>();
  const inFlight = new Map<string, Promise<void>>();
  const workspaceCreates = new Map<string, Promise<void>>();
  let recoveryTimer: ReturnType<typeof setInterval> | undefined;
  let stopping = false;

  function stopObserving(runId: string) {
    observers.get(runId)?.();
    observers.delete(runId);
  }

  function handleObservation(launch: LaunchIntent, observation: RunObservation) {
    if (observation.status !== 'turn-ended' && observation.status !== 'turn-succeeded') {
      if (observation.status === 'awaiting-reply' && recoverPublishedReport(launch)) return;
      store.ai.setStatus(launch.id, observation.status);
      return;
    }
    if (observation.agentId !== launch.agentId || !observation.turnId) return;
    if (observation.status === 'turn-succeeded') {
      store.ai.recordSuccessfulTurn(launch.id, observation.turnId);
      return;
    }
    if (observation.outcome !== 'completed') {
      store.ai.forgetSuccessfulTurn(launch.id, observation.turnId);
      store.ai.setStatus(launch.id, 'unfinished');
      return;
    }

    const text = reportText(observation.finalMessage, launch.id, launch.agentId);
    if (text) {
      if (store.ai.acceptReport(launch, observation.turnId, text, now().toISOString())) stopObserving(launch.id);
    }
    if (observation.finalMessage !== null) store.ai.checkSuccessfulTurn(launch.id, observation.turnId);
  }

  function recoverPublishedReport(launch: LaunchIntent): boolean {
    const text = publishedReport(launch);
    if (!text || !store.ai.acceptReport(launch, '', text, now().toISOString())) return false;
    stopObserving(launch.id);
    return true;
  }

  function reconcile(run: RecoverableRun): Promise<void> | undefined {
    if (!config || stopping) return;
    const { paseo } = config;
    const mustConfirm = !run.sessionConfirmed || run.status === 'launch-uncertain';
    if (!mustConfirm && observers.has(run.id)) return;
    const existing = inFlight.get(run.id);
    if (existing) return existing;

    const work = (async () => {
      try {
        const hostId = await paseo.hostId();
        if (stopping) return;
        if (run.hostId && hostId !== run.hostId) throw new Error('The run belongs to a different Paseo host.');
        const launch = store.ai.bindLaunch(run, hostId, run.model ?? await paseo.defaultModel());
        const workspace = store.ai.workspace(run.topicId)!;
        if (!workspace.established) {
          let creating = workspaceCreates.get(run.topicId);
          if (!creating) {
            creating = paseo.createWorkspace(workspace).then(id => {
              if (id !== workspace.workspaceId) throw new Error('Paseo returned a different workspace.');
              store.ai.confirmWorkspace(workspace);
            }).finally(() => workspaceCreates.delete(run.topicId));
            workspaceCreates.set(run.topicId, creating);
          }
          await creating;
        }

        let found = false;
        if (mustConfirm && run.hostId) {
          found = sameSession(launch, await paseo.findSession(launch));
        }
        if (stopping) return;
        if (!observers.has(run.id)) {
          const unsubscribe = await paseo.observe(launch, observation => {
            if (stopping) return;
            try {
              handleObservation(launch, observation);
            } catch (error) {
              app.log.error({ err: error, runId: run.id }, 'Home could not process the Paseo run update');
            }
          }, {
            successfulTurns: () => store.ai.uncheckedSuccessfulTurns(run.id),
            subscriptionLost: () => stopObserving(run.id),
          });
          if (stopping || !store.ai.recoverableRuns(run.taskId).some(current => current.id === run.id)) {
            unsubscribe();
            return;
          }
          observers.set(run.id, unsubscribe);
        }
        if (mustConfirm) {
          try {
            // Possession of a session alone does not confirm dispatch. Resume its original keyed launch.
            const address = await paseo.launch(launch);
            if (!sameSession(launch, address)) throw new Error('Paseo returned a different session.');
            store.ai.confirmSession(launch);
          } catch (error) {
            store.ai.markLaunchUncertain(launch, found);
            throw error;
          }
        }
      } catch (error) {
        if (!stopping) app.log.warn({ err: error, runId: run.id }, 'Home could not reconcile the Paseo run');
      }
    })().finally(() => inFlight.delete(run.id));
    inFlight.set(run.id, work);
    return work;
  }

  if (config) {
    function recover() {
      for (const run of store.ai.recoverableRuns()) void reconcile(run);
    }
    app.addHook('onReady', async () => {
      recover();
      recoveryTimer = setInterval(recover, 5_000).unref();
    });
  }

  app.get('/api/reports/pending', () => store.ai.pendingReports());
  app.get<{ Params: { reportId: string } }>('/api/reports/:reportId', (request, reply) =>
    store.ai.report(request.params.reportId) ?? reply.code(404).send({ message: 'Report not found.' }));
  app.post<{ Params: { reportId: string } }>('/api/reports/:reportId/review', (request, reply) =>
    store.ai.reviewReport(request.params.reportId, now().toISOString())
      ? reply.code(204).send()
      : reply.code(404).send({ message: 'Report not found.' }));

  app.post<{ Params: { topicId: string; taskId: string } }>('/api/topics/:topicId/tasks/:taskId/runs', async (request, reply) => {
    const { topicId, taskId } = request.params;
    const topic = store.getTopic(topicId);
    const task = topic?.thread.find(entry => entry.kind === 'task' && entry.id === taskId);
    if (!topic || task?.kind !== 'task') return reply.code(404).send({ message: 'Task not found.' });
    if (!config) return reply.code(503).send({ message: 'Paseo is not configured.' });

    const resultDirectory = config.resultDirectory && prepareResultDirectory(config.resultDirectory);
    const intent = store.ai.begin(topic, task, { ...config, resultDirectory }, now().toISOString());
    if (intent.status === 'ineligible') return reply.code(409).send({ message: 'Choose an open AI task.' });
    await reconcile(intent.run);
    return reply.code(202).send(store.getTopic(topicId));
  });

  return async () => {
    stopping = true;
    clearInterval(recoveryTimer);
    for (const unsubscribe of observers.values()) unsubscribe();
    await config?.paseo.close();
    await Promise.all(inFlight.values());
  };
}
