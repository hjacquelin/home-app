import { expect, test } from 'vitest';
import type { ThreadEntry } from './workflow.ts';
import { hasActiveThinkingRun, thinkingResult } from './thinking.ts';

const entry = (kind: string, status: string) => ({ kind, status }) as unknown as ThreadEntry;

test.each(['starting', 'running', 'failed'])('treats a %s thinking run as active', status => {
  expect(hasActiveThinkingRun([entry('thinking-run', status)])).toBe(true);
});

test.each(['ready', 'unfinished'])('treats a %s thinking run as finished', status => {
  expect(hasActiveThinkingRun([entry('thinking-run', status)])).toBe(false);
});

test('ignores finished runs and unrelated Thread entries', () => {
  expect(hasActiveThinkingRun([])).toBe(false);
  expect(hasActiveThinkingRun([entry('capture', 'open'), entry('thinking-run', 'ready')])).toBe(false);
});

const runId = 'thinking-run';
const proposal = { version: 1, runId, kind: 'plan', text: 'Measure the gap.' };

test.each([
  { title: 'AI task', result: { kind: 'task', text: 'Measure the gap.', owner: 'ai' } },
  { title: 'user task', result: { kind: 'task', text: 'Measure the gap.', owner: 'user' } },
  { title: 'completion', result: { kind: 'completion', text: 'The gap is measured.', taskId: 'task-1' } },
])('decodes a Thinking $title proposal with its associated fields', ({ result }) => {
  expect(thinkingResult(JSON.stringify({ version: 1, runId, ...result }), runId)).toEqual(result);
});

test.each([
  null,
  '',
  '{',
  'null',
  '42',
  JSON.stringify({ ...proposal, version: 2 }),
  JSON.stringify({ ...proposal, runId: 'other-run' }),
  JSON.stringify({ ...proposal, text: 42 }),
  JSON.stringify({ ...proposal, text: '   ' }),
  JSON.stringify({ ...proposal, kind: 'unknown', owner: 'ai', taskId: 'task-1' }),
  JSON.stringify({ ...proposal, kind: 'task', owner: 'other' }),
  JSON.stringify({ ...proposal, kind: 'completion', taskId: 42 }),
  JSON.stringify({ ...proposal, kind: 'completion', taskId: '' }),
  JSON.stringify({ ...proposal, text: 'x'.repeat(24_000) }),
])('rejects invalid Thinking payload %# with null', message => {
  expect(thinkingResult(message, runId)).toBeNull();
});
