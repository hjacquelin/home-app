import { expect, test } from 'vitest';
import type { Topic } from '../domain/workflow.ts';
import { topicContext } from './topic-context.ts';

const createdAt = '2026-11-30T10:00:00Z';

test('leaves AI thinking runs out of the Topic context thread and keeps task details', () => {
  const topic = {
    id: 'topic', title: 'Hallway',
    thread: [
      { kind: 'task', id: 'task-1', text: 'Measure the hinge.', owner: 'user', status: 'open', createdAt, completedAt: null },
      { kind: 'reflection', id: 'note-1', text: 'It is darker near the window.', createdAt },
      { kind: 'thinking-run', id: 'run-1', createdAt, captureId: null, status: 'ready', session: null,
        result: { kind: 'question', text: 'Which hinge?' }, decision: null, taskId: null },
    ],
  } as unknown as Topic;
  expect(topicContext(topic).thread).toStrictEqual([
    { id: 'task-1', kind: 'task', text: 'Measure the hinge.', owner: 'user', status: 'open' },
    { id: 'note-1', kind: 'reflection', text: 'It is darker near the window.' },
  ]);
});
