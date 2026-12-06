import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { WorkflowStore } from './workflow-store.ts';

test('replays Thread saves only when the request still identifies the same entry', () => {
  const store = new WorkflowStore(':memory:');
  const createdAt = '2026-04-02T12:00:00.000Z';
  try {
    const originalId = randomUUID();
    const first = store.saveCapture('Repair the gate', originalId, createdAt);
    const second = store.saveCapture('Clear the path', randomUUID(), createdAt);
    if (first.status !== 'created' || second.status !== 'created') throw new Error('Expected two new Topics');
    const topicId = first.topic.id;
    const otherId = second.topic.id;
    const captureId = randomUUID();
    const noteId = randomUUID();
    const taskId = randomUUID();

    expect(store.saveRelatedCapture(randomUUID(), 'Related Capture', captureId, createdAt)).toBeNull();
    expect(store.addTopicNote(randomUUID(), 'reflection', 'Reflection', noteId, createdAt)).toBeNull();
    expect(store.addTask(randomUUID(), 'Follow up', 'user', taskId, createdAt)).toBeNull();

    expect(store.saveRelatedCapture(topicId, 'Related Capture', captureId, createdAt)).toMatchObject({ status: 'created' });
    expect(store.saveRelatedCapture(topicId, 'Related Capture', captureId, createdAt)).toMatchObject({ status: 'replayed' });
    expect(store.saveRelatedCapture(otherId, 'Related Capture', captureId, createdAt)).toMatchObject({ status: 'conflict' });
    expect(store.saveRelatedCapture(topicId, 'Repair the gate', originalId, createdAt)).toMatchObject({ status: 'conflict' });
    expect(store.saveCapture('Related Capture', captureId, createdAt)).toMatchObject({ status: 'conflict' });

    expect(store.addTopicNote(topicId, 'reflection', 'Reflection', noteId, createdAt)).toMatchObject({ status: 'created' });
    expect(store.addTopicNote(topicId, 'reflection', 'Reflection', noteId, createdAt)).toMatchObject({ status: 'replayed' });
    expect(store.addTopicNote(otherId, 'reflection', 'Reflection', noteId, createdAt)).toMatchObject({ status: 'conflict' });
    expect(store.addTopicNote(topicId, 'takeaway', 'Reflection', noteId, createdAt)).toMatchObject({ status: 'conflict' });
    expect(store.addTopicNote(topicId, 'reflection', 'Changed wording', noteId, createdAt)).toMatchObject({ status: 'conflict' });

    expect(store.addTask(topicId, 'Follow up', 'user', taskId, createdAt)).toMatchObject({ status: 'created' });
    expect(store.addTask(topicId, 'Follow up', 'user', taskId, createdAt)).toMatchObject({ status: 'replayed' });
    expect(store.addTask(otherId, 'Follow up', 'user', taskId, createdAt)).toMatchObject({ status: 'conflict' });
    expect(store.addTask(topicId, 'Follow up', 'ai', taskId, createdAt)).toMatchObject({ status: 'conflict' });
    expect(store.addTask(topicId, 'Changed wording', 'user', taskId, createdAt)).toMatchObject({ status: 'conflict' });

    expect(store.saveRelatedCapture(topicId, 'After the Reflection', randomUUID(), createdAt))
      .toMatchObject({ status: 'created' });
    expect(store.getTopic(topicId)?.thread.map(entry => [entry.kind, 'text' in entry ? entry.text : null])).toEqual([
      ['original-capture', 'Repair the gate'], ['capture', 'Related Capture'],
      ['reflection', 'Reflection'], ['capture', 'After the Reflection'], ['task', 'Follow up'],
    ]);
    expect(store.getTopic(otherId)?.thread.map(entry => ('text' in entry ? entry.text : null))).toEqual(['Clear the path']);
  } finally {
    store.close();
  }
});
