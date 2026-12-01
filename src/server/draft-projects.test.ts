import { expect, test } from 'vitest';
import { parseDraftProjects } from './draft-projects.ts';

test('preserves local project keys, draft-host checkout paths and project IDs', () => {
  const gate = { repository: '/draft/gate', projectId: 'draft-gate' };
  const shed = { repository: 'D:\\draft\\shed' };
  expect(parseDraftProjects(JSON.stringify({ './gate': gate, './shed': shed }))).toEqual({
    './gate': gate,
    './shed': shed,
  });
});

test.each(['null', '[]', '{}', 'true', '{"gate":null}', '{"gate":{}}',
  '{"gate":{"repository":"draft/gate"}}', '{"gate":{"repository":3}}',
  '{"gate":{"repository":"/draft/gate","projectId":null}}',
])('rejects invalid isolated draft project maps (%s)', json => {
  expect(() => parseDraftProjects(json)).toThrow('Each isolated Paseo project needs an absolute checkout path on the draft host.');
});

test('preserves the JSON parse error for malformed draft configuration', () => {
  expect(() => parseDraftProjects('{')).toThrow(SyntaxError);
});
