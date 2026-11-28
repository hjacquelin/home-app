import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import type { FastifyReply } from 'fastify';
import { captureText } from '../domain/capture.ts';
import { registerAiRuns, type AiOptions } from './ai-runs.ts';
import { registerFocus } from './focus.ts';
import { registerReminders, type ReminderOptions } from './reminders.ts';
import { WorkflowStore } from './workflow-store.ts';
import { registerInitiatives } from './initiatives.ts';
import { registerWayfinder } from './wayfinder.ts';
import { registerThinking } from './thinking.ts';
import { registerUsageReview } from './usage-review.ts';
import { workspaceProvisioner } from './paseo-workspace.ts';

import { registerWorkspaceCleanup } from './workspace-cleanup.ts';

interface AppOptions {
  databasePath: string;
  now?: () => Date;
  assetsPath?: string;
  logger?: boolean;
  reminders?: ReminderOptions;
  ai?: AiOptions;
  repoPath?: string;
}

interface CaptureBody {
  text?: unknown;
  requestId?: unknown;
}

interface TopicParams {
  topicId: string;
}

function validRequestId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
}

export function createApp({ databasePath, now = () => new Date(), assetsPath, logger = false, reminders, ai, repoPath = process.cwd() }: AppOptions) {
  const app = Fastify({ logger });
  const store = new WorkflowStore(databasePath, ai?.draftHost?.browser);
  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/api/')) return;

    reply.header('Cache-Control', 'no-store');
    const fetchSite = request.headers['sec-fetch-site'];
    if (request.method !== 'GET' && fetchSite && fetchSite !== 'same-origin') {
      return reply.code(403).send({ message: 'Open Home to make changes.' });
    }
  });

  app.addHook('preHandler', (request, reply, done) => {
    const route = request.routeOptions.url;
    if (route?.startsWith('/api/topics/:topicId') && request.method !== 'GET' &&
        !(route === '/api/topics/:topicId' && request.method === 'DELETE') &&
        !['/api/topics/:topicId/archive', '/api/topics/:topicId/restore', '/api/topics/:topicId/revisit'].includes(route)) {
      const { topicId } = request.params as TopicParams;
      if (store.isTopicArchived(topicId)) {
        reply.code(409).send({ message: 'Restore this Topic before making changes.' });
        return;
      }
    }
    done();
  });

  function saveCapture(body: CaptureBody | undefined, reply: FastifyReply, topicId?: string) {
    const text = captureText(body?.text);
    const requestId = body?.requestId;
    if (!text) return reply.code(400).send({ message: 'Enter a thought to save.' });
    if (!validRequestId(requestId)) {
      return reply.code(400).send({ message: 'Capture request ID is invalid.' });
    }

    const createdAt = now().toISOString();
    const result = topicId === undefined
      ? store.saveCapture(text, requestId, createdAt)
      : store.saveRelatedCapture(topicId, text, requestId, createdAt);
    if (!result) return reply.code(404).send({ message: 'Topic not found.' });
    if (result.status === 'conflict') {
      return reply.code(409).send({ message: 'This request already saved a different Capture.' });
    }

    return reply.code(result.status === 'created' ? 201 : 200).send(result.topic);
  }

  app.post<{ Body: CaptureBody }>('/api/captures', (request, reply) => saveCapture(request.body, reply));
  app.post<{ Params: TopicParams; Body: CaptureBody }>('/api/topics/:topicId/captures', (request, reply) =>
    saveCapture(request.body, reply, request.params.topicId));

  app.get('/api/library', () => store.getLibrary());
  app.get('/api/library/archived', () => store.getArchivedTopics());

  app.post<{ Params: TopicParams }>('/api/topics/:topicId/archive', (request, reply) =>
    store.setTopicArchived(request.params.topicId, now().toISOString()) ??
      reply.code(404).send({ message: 'Topic not found.' }));

  app.post<{ Params: TopicParams }>('/api/topics/:topicId/restore', (request, reply) =>
    store.setTopicArchived(request.params.topicId, null) ??
      reply.code(404).send({ message: 'Topic not found.' }));

  const workspaceCleanup = registerWorkspaceCleanup(app, store.workspaceCleanup,
    ai ? [ai.paseo, ...(ai.draftHost ? [ai.draftHost.paseo] : [])] : []);

  app.delete<{ Params: TopicParams }>('/api/topics/:topicId', (request, reply) => {
    const result = store.deleteTopic(request.params.topicId);
    if (result === 'missing') return reply.code(404).send({ message: 'Topic not found.' });
    if (result !== 'deleted') return reply.code(409).send({ message: result });
    workspaceCleanup.retry();
    return reply.code(204).send();
  });

  app.get<{ Params: { topicId: string } }>('/api/topics/:topicId', (request, reply) => {
    return store.getTopic(request.params.topicId) ??
      reply.code(404).send({ message: 'Topic not found.' });
  });

  app.patch<{ Params: TopicParams; Body: { title?: unknown } }>('/api/topics/:topicId', (request, reply) => {
    const title = captureText(request.body?.title)?.trim();
    if (!title) return reply.code(400).send({ message: 'Enter a Topic name.' });
    return store.renameTopic(request.params.topicId, title) ??
      reply.code(404).send({ message: 'Topic not found.' });
  });

  app.post<{ Params: { topicId: string } }>('/api/topics/:topicId/revisit', (request, reply) => {
    const topicId = request.params.topicId;
    const visitedAt = now().toISOString();
    if (request.headers.prefer === 'return=representation') {
      return store.revisitTopic(topicId, visitedAt) ?? reply.code(404).send({ message: 'Topic not found.' });
    }
    if (!store.recordTopicRevisit(topicId, visitedAt)) {
      return reply.code(404).send({ message: 'Topic not found.' });
    }

    return reply.code(204).send();
  });

  app.post<{ Params: TopicParams; Body: CaptureBody & { kind?: unknown } }>('/api/topics/:topicId/notes', (request, reply) => {
    const { kind, text: input, requestId } = request.body ?? {};
    const text = captureText(input);
    if (kind !== 'reflection' && kind !== 'takeaway') {
      return reply.code(400).send({ message: 'Choose a Reflection or Takeaway.' });
    }
    if (!text) return reply.code(400).send({ message: 'Enter some wording to save.' });
    if (!validRequestId(requestId)) return reply.code(400).send({ message: 'Note request ID is invalid.' });

    const result = store.addTopicNote(request.params.topicId, kind, text, requestId, now().toISOString());
    if (!result) return reply.code(404).send({ message: 'Topic not found.' });
    if (result.status === 'conflict') return reply.code(409).send({ message: 'This request already saved a different note.' });
    return reply.code(result.status === 'created' ? 201 : 200).send(result.topic);
  });

  app.post<{ Params: TopicParams; Body: CaptureBody & { owner?: unknown } }>('/api/topics/:topicId/tasks', (request, reply) => {
    const { owner, text: input, requestId } = request.body ?? {};
    const text = captureText(input);
    if (!text) return reply.code(400).send({ message: 'Enter a task to save.' });
    if (owner !== 'user' && owner !== 'ai') return reply.code(400).send({ message: 'Choose a task owner.' });
    if (!validRequestId(requestId)) return reply.code(400).send({ message: 'Task request ID is invalid.' });

    const result = store.addTask(request.params.topicId, text, owner, requestId, now().toISOString());
    if (!result) return reply.code(404).send({ message: 'Topic not found.' });
    if (result.status === 'conflict') return reply.code(409).send({ message: 'This request already saved a different task.' });
    return reply.code(result.status === 'created' ? 201 : 200).send(result.topic);
  });

  app.post<{ Params: TopicParams & { taskId: string } }>('/api/topics/:topicId/tasks/:taskId/complete', (request, reply) => {
    const { topicId, taskId } = request.params;
    if (store.ai.isTicketDraftTask(taskId)) return reply.code(409).send({ message: 'Home completes the drafting task after publication.' });
    return store.completeTask(topicId, taskId, now().toISOString()) ??
      reply.code(404).send({ message: 'Task not found.' });
  });

  const provisionWorkspace = ai && workspaceProvisioner(ai.paseo, store.ai);
  const stopAiRuns = registerAiRuns(app, store, now, validRequestId, ai, provisionWorkspace);
  const stopThinking = registerThinking(app, store, now, validRequestId, ai, provisionWorkspace);
  const stopWayfinder = registerWayfinder(app, store, now, validRequestId, ai, provisionWorkspace);
  const stopUsageReview = registerUsageReview(app, store, now, validRequestId, ai);
  registerInitiatives(app, store, now, topicId => ai?.initiativeProjects?.[topicId]?.repository ?? ai?.repository ?? repoPath);
  registerFocus(app, store.focus);
  const stopReminders = registerReminders(app, store.reminders, now, reminders);
  app.addHook('onClose', async () => {
    workspaceCleanup.stop();
    await stopReminders();
    stopUsageReview();
    stopThinking();
    await stopWayfinder();
    await stopAiRuns();
    store.close();
  });

  if (assetsPath) {
    app.register(fastifyStatic, { root: assetsPath, index: false });
    for (const url of ['/', '/home', '/capture', '/library', '/library/initiatives', '/library/archived', '/topics/:topicId', '/reports/:reportId', '/reports/:reportId/from-topic', '/wayfinder/:id', '/wayfinder/:id/child/:child', '/wayfinder/:id/spec', '/usage-review', '/usage-review/:id']) {
      app.get(url, (_request, reply) => reply.sendFile('index.html', { maxAge: 0 }));
    }
  }

  return app;
}
