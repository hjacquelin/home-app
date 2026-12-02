import { lstatSync, linkSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { prepareResultDirectory, publishedResult } from './paseo-result-file.ts';

let temporary: string;
let directory: string;
let resultPath: string;
const id = 'run';

beforeEach(() => {
  temporary = mkdtempSync(join(tmpdir(), 'home-result-file-'));
  directory = prepareResultDirectory(join(temporary, 'results', 'topic'));
  resultPath = join(directory, id + '.json');
});

afterEach(() => rmSync(temporary, { recursive: true, force: true }));

test('reads only the canonical absolute path for the run and returns null for missing output', () => {
  expect(publishedResult({ id, resultPath })).toBeNull();
  writeFileSync(resultPath, '{"result":"café"}');
  expect(publishedResult({ id, resultPath })).toBe('{"result":"café"}');
  expect(publishedResult({ id: 'another-run', resultPath })).toBeNull();
  expect(publishedResult({ id, resultPath: id + '.json' })).toBeNull();
  const nonCanonical = [directory, '..', 'topic', id + '.json'].join(sep);
  expect(publishedResult({ id, resultPath: nonCanonical })).toBeNull();
});

test('rejects a directory or multiply linked file at the expected result path', () => {
  prepareResultDirectory(resultPath);
  expect(publishedResult({ id, resultPath })).toBeNull();
  rmSync(resultPath, { recursive: true });
  writeFileSync(resultPath, '{}');
  linkSync(resultPath, join(directory, 'other.json'));
  expect(publishedResult({ id, resultPath })).toBeNull();
});

test('reads up to the exact byte limit and rejects an over-limit or malformed UTF-8 result', () => {
  const atLimit = 'é'.repeat(256_000);
  writeFileSync(resultPath, atLimit);
  expect(publishedResult({ id, resultPath })).toBe(atLimit);
  writeFileSync(resultPath, atLimit + ' ');
  expect(publishedResult({ id, resultPath })).toBeNull();
  writeFileSync(resultPath, Buffer.from([0xc3, 0x28]));
  expect(publishedResult({ id, resultPath })).toBeNull();
});

test('requires publication within the inclusive completion window', () => {
  const timestamp = new Date('2026-11-30T10:00:00Z');
  writeFileSync(resultPath, '{}');
  utimesSync(resultPath, timestamp, timestamp);
  const mtime = lstatSync(resultPath).mtimeMs;
  const at = new Date(mtime).toISOString();
  const before = new Date(mtime - 1000).toISOString();
  const after = new Date(mtime + 1000).toISOString();
  const intent = { id, resultPath };
  expect(publishedResult(intent, { startedAt: at, finishedAt: at })).toBe('{}');
  expect(publishedResult(intent, { startedAt: before, finishedAt: before })).toBeNull();
  expect(publishedResult(intent, { startedAt: after, finishedAt: after })).toBeNull();
  expect(publishedResult(intent, { startedAt: 'invalid', finishedAt: after })).toBeNull();
});
