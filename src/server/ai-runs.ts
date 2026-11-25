import type { FastifyInstance } from 'fastify';
import { reportText } from '../domain/report.ts';
import type { LaunchIntent, PaseoAdapter, RunObservation } from './paseo-adapter.ts';
import type { WorkflowStore } from './workflow-store.ts';

export interface AiOptions {
  paseo: PaseoAdapter;
  repository: string;
  projectId?: string;
  model?: string;
}

export function registerAiRuns(app: FastifyInstance, store: WorkflowStore, now: () => Date, config?: AiOptions) {
  const observers = new Map<string, () => void>();
  const workspaceCreates = new Map<string, Promise<void>>();

  function stopObserving(runId: string) {
    observers.get(runId)?.();
    observers.delete(runId);
  }

  function handleObservation(launch: LaunchIntent, observation: RunObservation) {
    if (observation.status !== 'turn-ended') {
      store.ai.setStatus(launch.id, observation.status);
      return;
    }
    if (observation.agentId !== launch.agentId || !observation.turnId) return;

    if (observation.outcome !== 'completed') {
      store.ai.setStatus(launch.id, 'unfinished');
      return;
    }

    const text = reportText(observation.finalMessage, launch.id);
    if (text) {
      if (store.ai.acceptReport(launch, observation.turnId, text, now().toISOString())) stopObserving(launch.id);
    } else {
      store.ai.setStatus(launch.id, 'awaiting-reply');
    }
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

    const intent = store.ai.begin(topic, task, config, now().toISOString());
    if (intent.status === 'ineligible') return reply.code(409).send({ message: 'Choose an open AI task.' });
    if (intent.status !== 'created') return reply.code(202).send(topic);

    const { paseo } = config;
    const { run, workspace } = intent;
    let dispatchStarted = false;
    try {
      const [hostId, model] = await Promise.all([paseo.hostId(), run.model ?? paseo.defaultModel()]);
      const launch = store.ai.bindLaunch(run, hostId, model);
      if (!store.ai.workspace(topicId)?.established) {
        let creating = workspaceCreates.get(topicId);
        if (!creating) {
          creating = paseo.createWorkspace(workspace).then(id => {
            if (id !== workspace.workspaceId) throw new Error('Paseo returned a different workspace.');
            store.ai.confirmWorkspace(workspace);
          }).finally(() => workspaceCreates.delete(topicId));
          workspaceCreates.set(topicId, creating);
        }
        await creating;
      }

      const unsubscribe = await paseo.observe(launch, observation => {
        try {
          handleObservation(launch, observation);
        } catch (error) {
          request.log.error({ err: error, runId: run.id }, 'Home could not process the Paseo run update');
        }
      });
      observers.set(run.id, unsubscribe);
      dispatchStarted = true;
      const address = await paseo.launch(launch);
      if (address.hostId !== launch.hostId || address.agentId !== launch.agentId
          || address.workspaceId !== launch.workspaceId) {
        throw new Error('Paseo returned a different session.');
      }
      store.ai.confirmSession(launch);
    } catch {
      store.ai.setStatus(run.id, dispatchStarted ? 'launch-uncertain' : 'unfinished');
      request.log.warn({ runId: run.id }, 'Home could not confirm the Paseo launch');
    }
    return reply.code(202).send(store.getTopic(topicId));
  });

  return async () => {
    for (const unsubscribe of observers.values()) unsubscribe();
    await config?.paseo.close();
  };
}
