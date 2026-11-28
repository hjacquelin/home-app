import type { FastifyInstance } from 'fastify';
import { thinkingResult } from '../domain/thinking.ts';
import type { AiOptions } from './ai-runs.ts';
import type { WorkspaceIntent } from './paseo-adapter.ts';
import type { WorkflowStore } from './workflow-store.ts';

export function registerThinking(
  app: FastifyInstance, store: WorkflowStore, now: () => Date, validRequestId: (value: unknown) => value is string, config?: AiOptions,
  provisionWorkspace?: (workspace: WorkspaceIntent) => Promise<void>,
) {
  const observers = new Map<string, () => void>();
  const thinking = store.thinking;

  function stopObserving(id: string) {
    observers.get(id)?.();
    observers.delete(id);
  }

  app.post<{
    Params: { topicId: string; captureId: string };
    Body: { requestId?: unknown; includedTopicIds?: unknown };
  }>('/api/topics/:topicId/captures/:captureId/thinking', async (request, reply) => {
    const { topicId, captureId } = request.params;
    const { requestId, includedTopicIds = [] } = request.body ?? {};
    if (!validRequestId(requestId) || !Array.isArray(includedTopicIds) || !includedTopicIds.every(validRequestId)) {
      return reply.code(400).send({ message: 'Choose valid Topics to include.' });
    }
    const topic = store.getTopic(topicId);
    if (!topic?.captures.some(capture => capture.id === captureId)) {
      return reply.code(404).send({ message: 'Capture not found.' });
    }
    const includedTopics = [...new Set(includedTopicIds)].filter(id => id !== topicId).sort().map(id => store.getTopic(id));
    if (!includedTopics.every(included => included !== null)) {
      return reply.code(404).send({ message: 'An included Topic was not found.' });
    }
    if (includedTopics.some(included => included.archivedAt !== null)) {
      return reply.code(409).send({ message: 'Restore the included Topics before using them as AI context.' });
    }
    if (!config || !provisionWorkspace) return reply.code(503).send({ message: 'Paseo is not configured.' });
    const intent = thinking.begin(topic, captureId, includedTopics, requestId, config);
    if (intent.status === 'conflict') return reply.code(409).send({ message: 'This request started a different session.' });
    if (intent.status !== 'created') return reply.code(202).send(topic);

    const { run, workspace } = intent;
    const { paseo } = config;
    let dispatchStarted = false;
    try {
      const [hostId, model] = await Promise.all([paseo.hostId(), run.model ?? paseo.defaultModel()]);
      const launch = thinking.bindLaunch(run, hostId, model);
      await provisionWorkspace(workspace);
      let ready = false;
      const unsubscribe = await paseo.observe(launch, observation => {
        try {
          const { status } = observation;
          if (status !== 'turn-ended') {
            if (status === 'running' || status === 'awaiting-reply' || status === 'awaiting-permission' || status === 'unfinished') {
              thinking.setStatus(run.id, status);
            }
            return;
          }
          if (observation.agentId !== run.agentId || !observation.turnId) return;
          if (observation.outcome !== 'completed') {
            thinking.setStatus(run.id, 'unfinished');
            return;
          }
          const result = thinkingResult(observation.finalMessage, run.id);
          if (!result) {
            thinking.setStatus(run.id, 'awaiting-reply');
            return;
          }
          if (thinking.receive(launch, observation.turnId, result)) {
            ready = true;
            stopObserving(run.id);
          }
        } catch (error) {
          request.log.error({ err: error, runId: run.id }, 'Home could not process the thinking session update');
        }
      });
      if (ready) unsubscribe();
      else observers.set(run.id, unsubscribe);
      dispatchStarted = true;
      const address = await paseo.launch(launch);
      if (address.hostId !== hostId || address.workspaceId !== workspace.workspaceId || address.agentId !== run.agentId) {
        throw new Error('Paseo returned a different session.');
      }
      thinking.confirmSession(run.id);
    } catch {
      thinking.setStatus(run.id, dispatchStarted ? 'launch-uncertain' : 'unfinished');
    }
    return reply.code(202).send(store.getTopic(topicId));
  });

  app.post<{
    Params: { topicId: string; sessionId: string };
    Body: { decision?: unknown };
  }>('/api/topics/:topicId/thinking/:sessionId/decision', (request, reply) => {
    const decision = request.body?.decision;
    if (decision !== 'accept' && decision !== 'decline') return reply.code(400).send({ message: 'Choose whether to accept the proposal.' });
    const { topicId, sessionId } = request.params;
    const status = thinking.decide(topicId, sessionId, decision, now().toISOString());
    if (status === 'missing') return reply.code(404).send({ message: 'Thinking session not found.' });
    if (status === 'conflict') return reply.code(409).send({ message: 'This proposal is no longer available.' });
    return store.getTopic(topicId);
  });

  return () => {
    for (const id of observers.keys()) stopObserving(id);
  };
}
