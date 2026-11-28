import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { reviewResult, type ReviewContext, type ReviewSelection } from '../domain/usage-review.ts';
import type { AiOptions } from './ai-runs.ts';
import type { LaunchIntent, WorkspaceIntent } from './paseo-adapter.ts';
import type { WorkflowStore } from './workflow-store.ts';

type SelectionBody = { captureIds?: unknown; reflections?: unknown; takeaways?: unknown };

export function registerUsageReview(
  app: FastifyInstance, workflow: WorkflowStore, now: () => Date,
  validId: (value: unknown) => value is string, config?: AiOptions,
) {
  const store = workflow.usageReview;
  const observers = new Map<string, () => void>();
  const launching = new Set<string>();

  function stopObserving(id: string) {
    observers.get(id)?.();
    observers.delete(id);
  }

  function preview(body: SelectionBody | undefined) {
    const { captureIds, reflections = false, takeaways = false } = body ?? {};
    if (!Array.isArray(captureIds) || !captureIds.length || !captureIds.every(validId)
        || typeof reflections !== 'boolean' || typeof takeaways !== 'boolean') return null;

    const selection: ReviewSelection = { captureIds: [...new Set(captureIds)], reflections, takeaways };
    const material = store.context(selection);
    if (!material) return null;

    const context = JSON.stringify(material, null, 2);
    const revision = createHash('sha256').update(JSON.stringify([selection, context])).digest('hex');
    return { context, revision };
  }

  app.get('/api/usage-review', () => {
    const date = now();
    const since = new Date(date.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    return { since, until: date.toISOString(), latestReviewId: store.latestId(), ...store.activity(since, date.toISOString()) };
  });

  app.post<{ Body: SelectionBody }>('/api/usage-review/preview', (request, reply) =>
    preview(request.body) ?? reply.code(400).send({ message: 'Choose valid Captures to preview.' }));

  app.post<{ Body: SelectionBody & { requestId?: unknown; revision?: unknown } }>(
    '/api/usage-review/runs', async (request, reply) => {
      const { requestId, revision } = request.body ?? {};
      if (!validId(requestId) || typeof revision !== 'string') {
        return reply.code(400).send({ message: 'Preview the selected material before sending.' });
      }
      const existing = store.revision(requestId);
      if (existing === revision) return reply.code(202).send({ id: requestId });
      if (existing || !config) {
        return existing
          ? reply.code(409).send({ message: 'This request already sent a different preview.' })
          : reply.code(503).send({ message: 'Paseo is not configured.' });
      }
      const confirmed = preview(request.body);
      if (!confirmed || confirmed.revision !== revision) {
        return reply.code(409).send({ message: 'Preview the current selection before sending.' });
      }
      if (!store.start(requestId, revision, confirmed.context)) {
        if (store.revision(requestId) === revision) return reply.code(202).send({ id: requestId });
        return reply.code(409).send({ message: 'This request already sent a different preview.' });
      }

      launching.add(requestId);
      const { paseo } = config;
      const workspace: WorkspaceIntent = {
        topicId: requestId, workspaceId: 'wks_' + randomBytes(8).toString('hex'),
        title: 'Home usage review', repository: config.repository, projectId: config.projectId ?? null,
      };
      try {
        const [hostId, model] = await Promise.all([paseo.hostId(), config.model ?? paseo.defaultModel()]);
        if (await paseo.createWorkspace(workspace) !== workspace.workspaceId) {
          throw new Error('Paseo returned a different workspace.');
        }
        const launch: LaunchIntent = {
          id: requestId, topicId: workspace.topicId, workspaceId: workspace.workspaceId,
          taskId: requestId, task: 'Review Home usage', purpose: 'usage-review', agentId: randomUUID(),
          context: confirmed.context, hostId, model,
        };
        const captureIds = new Set((JSON.parse(confirmed.context) as ReviewContext).captures.map(capture => capture.id));
        let ready = false;
        const unsubscribe = await paseo.observe(launch, observation => {
          if (observation.status === 'turn-succeeded') return;
          if (observation.status !== 'turn-ended') {
            store.status(requestId, observation.status);
            return;
          }
          if (observation.agentId !== launch.agentId || !observation.turnId) return;
          if (observation.outcome !== 'completed') {
            store.status(requestId, 'unfinished');
            return;
          }
          const result = reviewResult(observation.finalMessage, requestId, captureIds);
          if (!result) {
            store.status(requestId, 'awaiting-reply');
            return;
          }
          store.receive(requestId, {
            ...result, tasks: result.tasks.map(task => ({ ...task, id: randomUUID() })),
          });
          ready = true;
          stopObserving(requestId);
        });
        if (ready) unsubscribe();
        else observers.set(requestId, unsubscribe);
        const address = await paseo.launch(launch);
        if (address.hostId !== hostId || address.workspaceId !== launch.workspaceId || address.agentId !== launch.agentId) {
          throw new Error('Paseo returned a different session.');
        }
        store.session(requestId, hostId, launch.agentId);
      } catch (error) {
        request.log.warn({ err: error, runId: requestId }, 'Home could not confirm the usage review launch');
        store.status(requestId, 'unfinished');
      } finally {
        launching.delete(requestId);
      }
      return reply.code(202).send({ id: requestId });
    },
  );

  app.get<{ Params: { id: string } }>('/api/usage-review/runs/:id', (request, reply) => {
    const { id } = request.params;
    const review = store.review(id);
    if (!review) return reply.code(404).send({ message: 'Usage review not found.' });
    if (review.status !== 'ready' && !launching.has(id) && !observers.has(id)) {
      return { ...review, status: 'unfinished' };
    }
    return review;
  });

  app.post<{ Params: { id: string }; Body: { taskIds?: unknown } }>(
    '/api/usage-review/runs/:id/tasks', (request, reply) => {
      const review = store.review(request.params.id);
      if (!review) return reply.code(404).send({ message: 'Usage review not found.' });
      if (!review.result) return reply.code(409).send({ message: 'The usage review is still in progress.' });

      const taskIds = request.body?.taskIds;
      if (!Array.isArray(taskIds) || !taskIds.length || !taskIds.every(validId)) {
        return reply.code(400).send({ message: 'Select the tasks to create.' });
      }
      const selected = new Set(taskIds);
      const tasks = review.result.tasks.filter(({ id }) => selected.has(id));
      if (tasks.length !== selected.size) {
        return reply.code(400).send({ message: 'Choose tasks from this review.' });
      }
      const requests = tasks.map(({ captureId, text, id }) => ({
        topicId: store.topicForCapture(captureId)!, text, requestId: id,
      }));
      if (!workflow.addUsageReviewTasks(requests, now().toISOString())) {
        return reply.code(409).send({ message: 'Restore the Topics before adding their follow-up tasks.' });
      }
      return store.review(review.id);
    },
  );

  return () => {
    for (const id of observers.keys()) stopObserving(id);
  };
}
