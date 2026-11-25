import type { Topic } from '../domain/workflow.ts';

export function topicContext(topic: Topic) {
  return {
    id: topic.id,
    title: topic.title,
    thread: topic.thread.map(entry => entry.kind === 'task'
      ? { id: entry.id, kind: entry.kind, text: entry.text, owner: entry.owner, status: entry.status }
      : { id: entry.id, kind: entry.kind, text: entry.text }),
  };
}
