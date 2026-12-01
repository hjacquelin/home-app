import { expect, test } from 'vitest';
import { reviewResult } from './usage-review.ts';

const runId = 'current-run';
const captureIds = new Set(['shared']);
const proposal = { captureId: 'shared', text: '  Measure the gate.  ' };
const result = {
  kind: 'usage-review', version: 1, runId, themes: '  Maintenance  ', friction: 'Finding supplies',
  tasks: [proposal],
};

test('preserves review prose and trims the text of a follow-up from a shared Capture', () => {
  expect(reviewResult(JSON.stringify(result), runId, captureIds)).toEqual({
    themes: '  Maintenance  ', friction: 'Finding supplies', tasks: [{ captureId: 'shared', text: 'Measure the gate.' }],
  });
  const biggest = { ...proposal, text: 'x'.repeat(1_000) };
  expect(reviewResult(JSON.stringify({ ...result, tasks: Array(10).fill(biggest) }), runId, captureIds)?.tasks).toHaveLength(10);
});

test.each([
  ['missing', null],
  ['malformed JSON', '{'],
  ['null JSON', 'null'],
  ['non-object JSON', '"review"'],
  ['oversized message', JSON.stringify({ ...result, themes: 'x'.repeat(24_000) })],
  ['wrong message kind', JSON.stringify({ ...result, kind: 'report' })],
  ['wrong version', JSON.stringify({ ...result, version: 2 })],
  ['another run', JSON.stringify({ ...result, runId: 'another' })],
  ['non-string themes', JSON.stringify({ ...result, themes: 42 })],
  ['blank themes', JSON.stringify({ ...result, themes: ' ' })],
  ['non-string friction', JSON.stringify({ ...result, friction: {} })],
  ['blank friction', JSON.stringify({ ...result, friction: ' ' })],
  ['non-array tasks', JSON.stringify({ ...result, tasks: {} })],
  ['too many tasks', JSON.stringify({ ...result, tasks: Array(11).fill(proposal) })],
  ['null task', JSON.stringify({ ...result, tasks: [null] })],
  ['non-string Capture ID', JSON.stringify({ ...result, tasks: [{ ...proposal, captureId: 1 }] })],
  ['unshared Capture', JSON.stringify({ ...result, tasks: [{ ...proposal, captureId: 'private' }] })],
  ['non-string task text', JSON.stringify({ ...result, tasks: [{ ...proposal, text: 1 }] })],
  ['blank task', JSON.stringify({ ...result, tasks: [{ ...proposal, text: ' ' }] })],
  ['oversized task', JSON.stringify({ ...result, tasks: [{ ...proposal, text: 'x'.repeat(1_001) }] })],
] as const)('rejects a usage review with %s', (_reason, message) => {
  expect(reviewResult(message, runId, captureIds)).toBeNull();
});
