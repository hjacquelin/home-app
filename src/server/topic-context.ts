import type { Topic } from '../domain/workflow.ts';

export function topicContext(topic: Topic) {
  return {
    id: topic.id,
    title: topic.title,
    thread: topic.thread
      .filter(entry => entry.kind !== 'thinking-run')
      .map(entry => entry.kind === 'task'
        ? { id: entry.id, kind: entry.kind, text: entry.text, owner: entry.owner, status: entry.status }
        : { id: entry.id, kind: entry.kind, text: entry.text }),
  };
}

export function resolveIncludedTopics(ids: string[], getTopic: (id: string) => Topic | null) {
  const topics = ids.map(getTopic);
  if (!topics.every(topic => topic !== null)) {
    return { status: 404, message: 'An included Topic was not found.' } as const;
  }
  if (topics.some(topic => topic.archivedAt !== null)) {
    return { status: 409, message: 'Restore the included Topics before using them as AI context.' } as const;
  }
  return { topics };
}
