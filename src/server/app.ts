import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { captureText } from '../domain/capture.ts';
import { WorkflowStore } from './workflow-store.ts';

interface AppOptions {
  databasePath: string;
  now?: () => Date;
  assetsPath?: string;
  logger?: boolean;
}

export function createApp({ databasePath, now = () => new Date(), assetsPath, logger = false }: AppOptions) {
  const app = Fastify({ logger });
  const store = new WorkflowStore(databasePath);
  app.addHook('onClose', () => store.close());
  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/api/')) return;

    reply.header('Cache-Control', 'no-store');
    const fetchSite = request.headers['sec-fetch-site'];
    if (request.method !== 'GET' && fetchSite && fetchSite !== 'same-origin') {
      return reply.code(403).send({ message: 'Open Home to make changes.' });
    }
  });

  app.post<{ Body: { text?: unknown; requestId?: unknown } }>('/api/captures', (request, reply) => {
    const text = captureText(request.body?.text);
    const requestId = request.body?.requestId;
    if (!text) return reply.code(400).send({ message: 'Enter a thought to save.' });
    if (typeof requestId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId)) {
      return reply.code(400).send({ message: 'Capture request ID is invalid.' });
    }

    const result = store.saveCapture(text, requestId, now().toISOString());
    if (result.status === 'conflict') {
      return reply.code(409).send({ message: 'This request already saved a different Capture.' });
    }

    return reply.code(result.status === 'created' ? 201 : 200).send(result.topic);
  });

  app.get('/api/library', () => store.getLibrary());

  app.get<{ Params: { topicId: string } }>('/api/topics/:topicId', (request, reply) => {
    return store.getTopic(request.params.topicId) ??
      reply.code(404).send({ message: 'Topic not found.' });
  });

  app.post<{ Params: { topicId: string } }>('/api/topics/:topicId/revisit', (request, reply) => {
    if (!store.recordTopicRevisit(request.params.topicId, now().toISOString())) {
      return reply.code(404).send({ message: 'Topic not found.' });
    }

    return reply.code(204).send();
  });

  if (assetsPath) {
    app.register(fastifyStatic, { root: assetsPath, index: false });
    for (const url of ['/', '/home', '/capture', '/library', '/topics/:topicId']) {
      app.get(url, (_request, reply) => reply.sendFile('index.html', { maxAge: 0 }));
    }
  }

  return app;
}
