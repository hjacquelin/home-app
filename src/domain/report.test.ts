import { expect, test } from 'vitest';
import { reportResult, reportText } from './report.ts';

const envelope = { version: 1, runId: 'run', kind: 'report', reportMarkdown: '## Result', agentId: 'agent' };

test.each(['', 'json', 'JSON', 'json  '])('accepts a whole fenced result with language "%s"', language => {
  const message = '  ```' + language + '\n' + JSON.stringify(envelope) + '\n```  ';
  expect(reportResult(message, 'run', 'agent', true)).toEqual(envelope);
  expect(reportText(message, 'run')).toBe('## Result');
});

test.each(['comment before\n', '\ncomment after'])('rejects prose outside the report fence (%j)', prose => {
  const fenced = '```json\n' + JSON.stringify(envelope) + '\n```';
  const message = prose.startsWith('\n') ? fenced + prose : prose + fenced;
  expect(reportResult(message, 'run')).toBeNull();
});

test('accepts the exact message size limit', () => {
  const empty = { ...envelope, reportMarkdown: '' };
  const reportMarkdown = 'a'.repeat(128_000 - JSON.stringify(empty).length);
  expect(reportText(JSON.stringify({ ...empty, reportMarkdown }), 'run')).toBe(reportMarkdown);
  expect(reportResult(JSON.stringify({ ...empty, reportMarkdown: reportMarkdown + 'a' }), 'run')).toBeNull();
});

test('requires a matching agent only when the caller provides an agent to check', () => {
  const { agentId, ...legacy } = envelope;
  const legacyMessage = JSON.stringify(legacy);
  expect(reportResult(legacyMessage, 'run', agentId)).toEqual(legacy);
  expect(reportText(legacyMessage, 'run', agentId)).toBe('## Result');
  expect(reportResult(legacyMessage, 'run', agentId, true)).toBeNull();
  expect(reportResult(JSON.stringify(envelope), 'run', 'another-agent')).toBeNull();
  expect(reportResult(JSON.stringify(envelope), 'run', undefined, true)).toEqual(envelope);
  expect(reportResult(JSON.stringify({ ...legacy, agentId: null }), 'run', agentId)).toBeNull();
});

test.each([
  null, '', 'not json', 'null', 'true', '[]',
  JSON.stringify({ ...envelope, version: 2 }),
  JSON.stringify({ ...envelope, runId: 'other' }),
  JSON.stringify({ ...envelope, kind: 'tickets' }),
  JSON.stringify({ ...envelope, reportMarkdown: 42 }),
  JSON.stringify({ ...envelope, reportMarkdown: ' \n\t' }),
])('returns null for an invalid report envelope (%j)', message => {
  expect(reportResult(message, 'run')).toBeNull();
});
