import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, realpathSync, type Stats } from 'node:fs';
import { basename, dirname, isAbsolute, resolve } from 'node:path';

import type { LaunchIntent } from './paseo-adapter.ts';

const maxFileBytes = 128_000 * 4;
type CompletionWindow = { startedAt: string; finishedAt: string };

export function prepareResultDirectory(path: string): string {
  const directory = resolve(path);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  return realpathSync(directory);
}

export function publishedResult(
  { id, resultPath }: Pick<LaunchIntent, 'id' | 'resultPath'>,
  completedBetween?: CompletionWindow,
): string | null {
  if (!resultPath || !isAbsolute(resultPath) || basename(resultPath) !== id + '.json') return null;
  try {
    if (realpathSync(dirname(resultPath)) !== dirname(resultPath)) return null;
    const expected = lstatSync(resultPath);
    if (!expected.isFile() || expected.nlink !== 1 || expected.size > maxFileBytes) return null;
    const fd = openSync(resultPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      return readResult(fd, expected, completedBetween);
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

function readResult(fd: number, expected: Stats, completedBetween?: CompletionWindow): string | null {
  const actual = fstatSync(fd);
  if (!actual.isFile() || actual.dev !== expected.dev || actual.ino !== expected.ino
      || actual.nlink !== 1 || actual.size !== expected.size) return null;
  if (completedBetween) {
    const start = Date.parse(completedBetween.startedAt);
    const end = Date.parse(completedBetween.finishedAt);
    if (!(actual.mtimeMs >= start && actual.mtimeMs <= end)) return null;
  }
  const bytes = Buffer.alloc(actual.size + 1);
  let offset = 0;
  while (offset < bytes.length) {
    const read = readSync(fd, bytes, offset, bytes.length - offset, null);
    if (read === 0) break;
    offset += read;
  }
  if (offset !== actual.size) return null;
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, offset));
}
