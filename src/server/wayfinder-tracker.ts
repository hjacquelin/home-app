import { closeSync, constants, fstatSync, openSync, readSync, realpathSync, statSync, type BigIntStats } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { childNamePattern } from '../domain/wayfinder.ts';

export interface TrackerCheckout {
  root: string;
  identity: string;
}

function identity(stat: BigIntStats): string {
  return [stat.dev, stat.ino, stat.birthtimeNs].join(':');
}

export function trackerCheckout(path: string): TrackerCheckout | null {
  try {
    const root = realpathSync.native(resolve(path));
    const stat = statSync(root, { bigint: true });
    return stat.isDirectory() ? { root, identity: identity(stat) } : null;
  } catch {
    return null;
  }
}

export function sameCheckout(checkout: TrackerCheckout): boolean {
  const current = trackerCheckout(checkout.root);
  return current?.root === checkout.root && current.identity === checkout.identity;
}

const mapPathPattern = /^\.scratch\/[\p{L}\p{N}_-]+\/map\.md$/u;

function readMarkdown(fd: number, size: number): string | null {
  const bytes = Buffer.alloc(size + 1);
  let offset = 0;
  while (offset < bytes.length) {
    const read = readSync(fd, bytes, offset, bytes.length - offset, null);
    if (read === 0) break;
    offset += read;
  }
  if (offset !== size) return null;
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, offset));
}

export function trackerMarkdown(checkout: TrackerCheckout, path: string) {
  if (!sameCheckout(checkout)) return null;
  const file = resolve(checkout.root, path);
  const scoped = relative(checkout.root, file);
  if (!scoped || scoped.startsWith('..') || isAbsolute(scoped)) return null;
  try {
    // Reject aliases anywhere in the chain, including junctions and symlinks within the checkout.
    if (realpathSync.native(file) !== file) return null;
    const expected = statSync(file, { bigint: true });
    if (!expected.isFile() || expected.nlink !== 1n || expected.size > 512_000n) return null;
    const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const actual = fstatSync(fd, { bigint: true });
      if (identity(actual) !== identity(expected) || actual.nlink !== 1n ||
          realpathSync.native(file) !== file || !sameCheckout(checkout)) return null;
      if (actual.size !== expected.size) return null;
      const markdown = readMarkdown(fd, Number(actual.size));
      return markdown === null ? null : { markdown, identity: identity(actual) };
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

export function trackerMap(checkout: TrackerCheckout, input: unknown) {
  if (typeof input !== 'string') return null;
  const path = input.replaceAll('\\', '/');
  if (!mapPathPattern.test(path)) return null;
  const document = trackerMarkdown(checkout, path);
  const heading = document?.markdown.match(/^# +(.+?)\s*$/m)?.[1];
  if (!heading || !document || !/^Labels?:[^\S\r\n]*wayfinder:map[^\S\r\n]*\r?$/m.test(document.markdown)) return null;
  return { ...document, path, heading };
}

export function trackerSpec(checkout: TrackerCheckout, mapPath: string) {
  return trackerMarkdown(checkout, join(dirname(mapPath), 'spec.md'));
}

export function trackerChild(checkout: TrackerCheckout, mapPath: string, child: unknown) {
  if (typeof child !== 'string' || !childNamePattern.test(child)) return null;
  return trackerMarkdown(checkout, join(dirname(mapPath), 'issues', child));
}
