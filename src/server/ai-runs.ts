import type { FastifyInstance } from 'fastify';
import { reportText } from '../domain/report.ts';
import type { RecoverableRun } from './ai-store.ts';
import type { LaunchIntent, PaseoAdapter, RunObservation, SessionAddress, WorkspaceIntent } from './paseo-adapter.ts';
import { prepareResultDirectory, publishedResult } from './paseo-result-file.ts';
import { localTicket, ticketDraftResult } from './ticket-drafting.ts';
import type { WorkflowStore } from './workflow-store.ts';

export interface AiOptions {
  paseo: PaseoAdapter;
  repository: string;
  projectId?: string;
  model?: string;
  resultDirectory?: string;
  wayfinderTracker?: string;
  initiativeProjects?: Record<string, { repository: string; projectId?: string }>;
}

function sameSession(intent: LaunchIntent, address: SessionAddress | null): boolean {
  return address?.hostId === intent.hostId && address.agentId === intent.agentId && address.workspaceId === intent.workspaceId;
}

export function registerAiRuns(
  app: FastifyInstance, store: WorkflowStore, now: () => Date, config?: AiOptions,
  provisionWorkspace?: (workspace: WorkspaceIntent) => Promise<void>,
) {
  const observers = new Map<string, () => void>();
  const inFlight = new Map<string, Promise<void>>();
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

    acceptResult(launch, observation.turnId, observation.finalMessage);
    if (observation.finalMessage !== null) store.ai.checkSuccessfulTurn(launch.id, observation.turnId);
  }

  function acceptResult(launch: LaunchIntent, turnId: string, message: string | null, fromFile = false): boolean {
    const draft = ticketDraftResult(message, launch);
    const text = launch.ticketDraft ? draft?.text : reportText(message, launch.id, launch.agentId, fromFile);
    if (!text || !store.ai.acceptReport(launch, turnId, text, now().toISOString(), draft?.tickets)) return false;
    stopObserving(launch.id);
    return true;
  }

  function recoverPublishedReport(launch: LaunchIntent): boolean {
    return acceptResult(launch, '', publishedResult(launch), true);
  }

  function reconcile(run: RecoverableRun): Promise<void> | undefined {
    if (!config || !provisionWorkspace || stopping) return;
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
        await provisionWorkspace(store.ai.workspace(run.topicId)!);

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
  app.get<{ Params: { reportId: string; index: string } }>('/api/reports/:reportId/tickets/:index', (request, reply) => {
    const { reportId, index } = request.params;
    const saved = /^\d+$/.test(index) ? store.ai.ticketReference(reportId, Number(index)) : null;
    const text = saved && localTicket(saved.repository, reportId, saved.reference);
    return text === null
      ? reply.code(404).send({ message: 'Implementation ticket not found.' })
      : reply.header('X-Content-Type-Options', 'nosniff').type('text/plain; charset=utf-8').send(text);
  });
  app.post<{ Params: { reportId: string } }>('/api/reports/:reportId/review', (request, reply) =>
    store.ai.reviewReport(request.params.reportId, now().toISOString())
      ? reply.code(204).send()
      : reply.code(404).send({ message: 'Report not found.' }));

  app.post<{ Params: { topicId: string } }>('/api/topics/:topicId/ticket-drafting/runs', async (request, reply) => {
    const topic = store.getTopic(request.params.topicId);
    if (!topic?.initiative) return reply.code(404).send({ message: 'Initiative not found.' });
    const spec = topic.initiative.spec;
    if (!spec?.approvedAt) return reply.code(409).send({ message: 'Approve the linked Spec before drafting tickets.' });
    if (!config) return reply.code(503).send({ message: 'Paseo is not configured.' });

    const project = config.initiativeProjects?.[topic.id] ?? config;
    const workspace = store.ai.workspace(topic.id);
    if (workspace && (workspace.repository !== project.repository || workspace.projectId !== (project.projectId ?? null))) {
      return reply.code(409).send({ message: 'This Initiative already has a Paseo workspace in a different project.' });
    }
    const resultDirectory = config.resultDirectory && prepareResultDirectory(config.resultDirectory);
    const intent = store.ai.beginTicketDraft(topic, spec.reference, { ...project, model: config.model, resultDirectory }, now().toISOString());
    if (intent.status !== 'ineligible') await reconcile(intent.run);
    return reply.code(202).send(store.getTopic(topic.id));
  });

  app.post<{ Params: { topicId: string; taskId: string } }>('/api/topics/:topicId/tasks/:taskId/runs', async (request, reply) => {
    const { topicId, taskId } = request.params;
    const topic = store.getTopic(topicId);
    const task = topic?.thread.find(entry => entry.kind === 'task' && entry.id === taskId);
    if (!topic || task?.kind !== 'task') return reply.code(404).send({ message: 'Task not found.' });
    if (store.ai.isTicketDraftTask(taskId)) return reply.code(409).send({ message: 'Use the Initiative ticket drafting action.' });
    if (!config) return reply.code(503).send({ message: 'Paseo is not configured.' });

    const resultDirectory = config.resultDirectory && prepareResultDirectory(config.resultDirectory);
    const intent = store.ai.begin(topic, task, { ...config, ...config.initiativeProjects?.[topicId], resultDirectory }, now().toISOString());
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
