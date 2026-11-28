import { resolveIncludedTopics } from './topic-context.ts';
import { topicWriteGuard } from './topic-write-guard.ts';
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
  const inFlight = new Map<string, Promise<void>>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopping = false;

  function reconcile(run: ReturnType<typeof thinking.pending>[number]) {
    if (!config || !provisionWorkspace || stopping || observers.has(run.id)) return;
    const existing = inFlight.get(run.id);
    if (existing) return existing;

    const { paseo } = config;
    const work = store.duringTopicWork(run.topicId, async () => {
      let dispatchStarted = false;
      try {
        const [hostId, model] = await Promise.all([paseo.hostId(), run.model ?? paseo.defaultModel()]);
        if (stopping) return;
        if (run.hostId && hostId !== run.hostId) throw new Error('The Thinking session belongs to another Paseo host.');
        const launch = thinking.bindLaunch(run, hostId, model);
        if (!run.confirmed) await provisionWorkspace(store.ai.workspace(run.topicId)!);
        if (stopping) return;

        let ready = false;
        let lost = false;
        const unsubscribe = await paseo.observe(launch, observation => {
          if (stopping || ready) return;
          try {
            const { status } = observation;
            if (status === 'turn-succeeded') return;
            if (status !== 'turn-ended') {
              thinking.setStatus(run.id, status);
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
            app.log.error({ err: error, runId: run.id }, 'Home could not process the Thinking session update');
          }
        }, {
          successfulTurns: () => [],
          checkedTurns: () => thinking.checkedTurns(run.id),
          subscriptionLost: () => {
            lost = true;
            stopObserving(run.id);
          },
        });
        if (ready || lost || stopping) {
          unsubscribe();
          return;
        }
        observers.set(run.id, unsubscribe);
        if (run.confirmed) return;
        dispatchStarted = true;
        const address = await paseo.launch(launch);
        if (address.hostId !== hostId || address.workspaceId !== launch.workspaceId || address.agentId !== run.agentId) {
          throw new Error('Paseo returned a different session.');
        }
        thinking.confirmSession(run.id);
      } catch (error) {
        stopObserving(run.id);
        if (stopping) return;
        if (dispatchStarted) thinking.setStatus(run.id, 'launch-uncertain');
        app.log.warn({ err: error, runId: run.id }, 'Home could not reconcile the Thinking session');
      }
    }).finally(() => inFlight.delete(run.id));
    inFlight.set(run.id, work);
    return work;
  }

  if (config) {
    const recover = () => {
      for (const run of thinking.pending()) void reconcile(run);
    };
    app.addHook('onReady', async () => {
      recover();
      timer = setInterval(recover, 5_000).unref();
    });
  }

  function stopObserving(id: string) {
    observers.get(id)?.();
    observers.delete(id);
  }

  app.post<{
    Params: { topicId: string; captureId: string };
    Body: { requestId?: unknown; includedTopicIds?: unknown };
  }>('/api/topics/:topicId/captures/:captureId/thinking', topicWriteGuard(store), async (request, reply) => {
    const { topicId, captureId } = request.params;
    const { requestId, includedTopicIds = [] } = request.body ?? {};
    if (!validRequestId(requestId) || !Array.isArray(includedTopicIds) || !includedTopicIds.every(validRequestId)) {
      return reply.code(400).send({ message: 'Choose valid Topics to include.' });
    }
    const topic = store.getTopic(topicId);
    if (!topic?.captures.some(capture => capture.id === captureId)) {
      return reply.code(404).send({ message: 'Capture not found.' });
    }
    const included = resolveIncludedTopics([...new Set(includedTopicIds)].filter(id => id !== topicId).sort(), id => store.getTopic(id));
    if (included.status) return reply.code(included.status).send({ message: included.message });
    if (!config || !provisionWorkspace) return reply.code(503).send({ message: 'Paseo is not configured.' });
    const intent = thinking.begin(topic, captureId, included.topics, requestId, config);
    if (intent.status === 'conflict') return reply.code(409).send({ message: 'This request started a different session.' });
    if (intent.status !== 'created') return reply.code(202).send(topic);

    await reconcile({ ...intent.run, hostId: null, confirmed: 0 });
    return reply.code(202).send(store.getTopic(topicId));
  });

  app.post<{
    Params: { topicId: string; sessionId: string };
    Body: { decision?: unknown };
  }>('/api/topics/:topicId/thinking/:sessionId/decision', topicWriteGuard(store), (request, reply) => {
    const decision = request.body?.decision;
    if (decision !== 'accept' && decision !== 'decline') return reply.code(400).send({ message: 'Choose whether to accept the proposal.' });
    const { topicId, sessionId } = request.params;
    const status = thinking.decide(topicId, sessionId, decision, now().toISOString());
    if (status === 'missing') return reply.code(404).send({ message: 'Thinking session not found.' });
    if (status === 'conflict') return reply.code(409).send({ message: 'This proposal is no longer available.' });
    return store.getTopic(topicId);
  });

  return async () => {
    stopping = true;
    clearInterval(timer);
    for (const id of observers.keys()) stopObserving(id);
    await Promise.all(inFlight.values());
  };
}
