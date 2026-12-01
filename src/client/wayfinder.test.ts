// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import type { WayfinderRun } from '../domain/wayfinder.ts';
import { WayfinderScreen, WayfinderSession } from './wayfinder.tsx';

test('a reopened map links the source Capture, Spec and numbered child in the same exploration', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  const captureUrl = '/topics/topic#capture-source';
  const fetchDocument = vi.fn(async () => Response.json({
    captureUrl, hasSpec: true,
    markdown: '# Map\n\n[Child](./issues/01-enfant.md) [Spec](spec.md) [Anchor](#heading) [Other](https://example.com)',
  }));
  vi.stubGlobal('fetch', fetchDocument);
  try {
    await act(async () => root.render(createElement(WayfinderScreen, { id: 'run', spec: false })));
    expect(fetchDocument).toHaveBeenCalledWith('/api/wayfinder/run/document', { signal: expect.any(AbortSignal) });
    const links = Array.from(container.querySelectorAll('a'), link => [link.textContent, link.getAttribute('href')]);
    expect(links).toEqual([
      ['Source Capture', captureUrl], ['Open Spec', '/wayfinder/run/spec'],
      ['Child', '/wayfinder/run/child/01-enfant.md'], ['Spec', '/wayfinder/run/spec'], ['Anchor', '#heading'],
    ]);
    expect(container.textContent).toContain('Other');
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

test('an unavailable Wayfinder reference offers relinking and shows a rejected path', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const fetchDocument = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'POST'
    ? Response.json({ message: 'Choose a map.' }, { status: 400 })
    : Response.json({ message: 'The Wayfinder map is unavailable.', canRelink: true }, { status: 404 }));
  vi.stubGlobal('fetch', fetchDocument);
  try {
    const run: WayfinderRun = { id: 'run', sourceCaptureId: 'source', status: 'reference-unavailable', session: null };
    await act(() => root.render(createElement(WayfinderSession, { run })));
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/wayfinder/run');
    expect(container.textContent).toContain('map reference is unavailable');
    await act(async () => root.render(createElement(WayfinderScreen, { id: 'run', spec: false })));
    const path = container.querySelector('input')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(() => {
      setValue.call(path, ' .scratch/moved/map.md ');
      path.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => container.querySelector('button')!.click());
    expect(fetchDocument).toHaveBeenLastCalledWith('/api/wayfinder/run/relink', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ path: '.scratch/moved/map.md' }),
    }));
    expect(container.querySelector('[role=alert]')?.textContent).toBe('Choose a map.');
    expect(container.querySelector('button')?.disabled).toBe(false);
  } finally {
    await act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
