import { topicWriteGuard } from './topic-write-guard.ts';
import type { FastifyInstance } from 'fastify';
import type { WorkflowStore } from './workflow-store.ts';

export function registerFocus(app: FastifyInstance, store: WorkflowStore) {
  const focus = store.focus;
  app.get('/api/focus', () => focus.getFocus());
  const activeTopic = () => ({ activeTopicId: focus.getActiveTopicId() });
  app.get('/api/active-topic', activeTopic);

  app.put<{ Params: { topicId: string } }>('/api/topics/:topicId/active', topicWriteGuard(store), (request, reply) => {
    if (!focus.chooseTopic(request.params.topicId)) {
      return reply.code(404).send({ message: 'Topic not found.' });
    }
    return activeTopic();
  });

  app.delete<{ Params: { topicId: string } }>('/api/topics/:topicId/active', topicWriteGuard(store), request => {
    focus.clearTopic(request.params.topicId);
    return activeTopic();
  });
}
