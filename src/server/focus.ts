import type { FastifyInstance } from 'fastify';
import type { FocusStore } from './focus-store.ts';

export function registerFocus(app: FastifyInstance, focus: FocusStore) {
  app.get('/api/focus', () => focus.getFocus());
  const activeTopic = () => ({ activeTopicId: focus.getActiveTopicId() });
  app.get('/api/active-topic', activeTopic);

  app.put<{ Params: { topicId: string } }>('/api/topics/:topicId/active', (request, reply) => {
    if (!focus.chooseTopic(request.params.topicId)) {
      return reply.code(404).send({ message: 'Topic not found.' });
    }
    return activeTopic();
  });

  app.delete<{ Params: { topicId: string } }>('/api/topics/:topicId/active', request => {
    focus.clearTopic(request.params.topicId);
    return activeTopic();
  });
}
