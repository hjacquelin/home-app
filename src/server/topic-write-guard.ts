import type { FastifyReply, FastifyRequest, HookHandlerDoneFunction } from 'fastify';
import type { WorkflowStore } from './workflow-store.ts';

export function rejectArchivedTopic(store: WorkflowStore, topicId: string, reply: FastifyReply) {
  return store.isTopicArchived(topicId)
    ? reply.code(409).send({ message: 'Restore this Topic before making changes.' })
    : undefined;
}

export function topicWriteGuard(store: WorkflowStore) {
  return {
    preHandler: (request: FastifyRequest<{ Params: { topicId: string } }>, reply: FastifyReply, done: HookHandlerDoneFunction) => {
      if (!rejectArchivedTopic(store, request.params.topicId, reply)) done();
    },
  };
}
