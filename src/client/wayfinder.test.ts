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
    source: { url: captureUrl, kind: 'capture' }, hasSpec: true,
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

test('a Topic exploration links back to its Topic', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ source: { url: '/topics/topic', kind: 'topic' }, hasSpec: false, markdown: '# Map' })));
  try {
    await act(async () => root.render(createElement(WayfinderScreen, { id: 'run', spec: false })));
    expect(container.querySelector('a')?.textContent).toBe('Source Topic');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/topics/topic');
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

function mountWayfinder() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  return {
    container,
    render: async (element: ReturnType<typeof createElement>) => act(async () => root.render(element)),
    close: async () => {
      await act(() => root.unmount());
      vi.unstubAllGlobals();
    },
  };
}

test.each([
  { page: 'map', props: { spec: false }, query: '', links: [
    ['Open Spec', '/wayfinder/run/spec'], ['Spec file', '/wayfinder/run/spec'],
    ['Numbered issue', '/wayfinder/run/child/01-enfant.md'],
  ] },
  { page: 'Spec', props: { spec: true }, query: '?spec=1', links: [
    ['Wayfinder map', '/wayfinder/run'], ['Map file', '/wayfinder/run'],
    ['Numbered issue', '/wayfinder/run/child/01-enfant.md'],
  ] },
  { page: 'child', props: { spec: false, child: '01-東京.md' }, query: '?child=01-%E6%9D%B1%E4%BA%AC.md', links: [
    ['Wayfinder map', '/wayfinder/run'], ['Parent map', '/wayfinder/run'],
    ['Numbered issue', '/wayfinder/run/child/01-enfant.md'], ['Sibling', '/wayfinder/run/child/02-next.md'],
  ] },
])('rewrites only supported tracker links on the $page page', async ({ props, query, links }) => {
  const view = mountWayfinder();
  const markdown = [
    '[Map file](map.md)', '[Parent map](../map.md)', '[Spec file](spec.md)',
    '[Numbered issue](issues/01-enfant.md)', '[Sibling](./02-next.md)',
    '[Unnumbered](issues/notes.md)', '[Nested](issues/nested/03-next.md)',
  ].join(' ');
  const fetchDocument = vi.fn(async () => Response.json({
    source: { url: '/topics/topic#capture-source', kind: 'capture' }, hasSpec: true, markdown,
  }));
  vi.stubGlobal('fetch', fetchDocument);
  try {
    await view.render(createElement(WayfinderScreen, { id: 'run', ...props }));
    expect(fetchDocument).toHaveBeenCalledWith('/api/wayfinder/run/document' + query, {
      signal: expect.any(AbortSignal),
    });
    expect(Array.from(view.container.querySelectorAll('a'), link => [link.textContent, link.getAttribute('href')]))
      .toEqual([['Source Capture', '/topics/topic#capture-source'], ...links]);
    expect(view.container.textContent).toContain('Unnumbered');
    expect(view.container.textContent).toContain('Nested');
  } finally {
    await view.close();
  }
});

test('shows links only for active sessions and explains a finished exploration without a map', async () => {
  const view = mountWayfinder();
  const run = {
    id: 'run #1',
    sourceCaptureId: 'source',
    session: { nativeUrl: 'paseo://example/run', browserUrl: 'https://example.com/run' },
  };
  try {
    await view.render(createElement(WayfinderSession, { run: { ...run, status: 'running' } }));
    expect(view.container.textContent).toContain('Working in Paseo');
    expect(Array.from(view.container.querySelectorAll('a'), link => link.getAttribute('href')))
      .toEqual(['paseo://example/run', 'https://example.com/run', '/wayfinder/run%20%231']);
    await view.render(createElement(WayfinderSession, { run: { ...run, status: 'no-map' } }));
    expect(view.container.textContent).toBe('Wayfinder finished without a map.');
    expect(view.container.querySelector('a')).toBeNull();
    await view.render(createElement(WayfinderSession, { run: { ...run, status: 'completed' } }));
    expect(view.container.textContent).toBe('');
  } finally {
    await view.close();
  }
});

test('shows a loading failure for the active document and ignores a canceled request on navigation', async () => {
  const view = mountWayfinder();
  const first = Promise.withResolvers<Response>();
  const second = Promise.withResolvers<Response>();
  const fetchDocument = vi.fn<typeof fetch>().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  vi.stubGlobal('fetch', fetchDocument);
  try {
    await view.render(createElement(WayfinderScreen, { id: 'first', spec: false }));
    expect(view.container.textContent).toBe('Loading Wayfinder…');
    const signal = fetchDocument.mock.calls[0][1]?.signal;
    expect(signal?.aborted).toBe(false);
    await view.render(createElement(WayfinderScreen, { id: 'second', spec: false }));
    expect(signal?.aborted).toBe(true);
    await act(async () => first.reject(new DOMException('Canceled', 'AbortError')));
    expect(view.container.textContent).toBe('Loading Wayfinder…');
    await act(async () => second.reject(new Error('Offline')));
    expect(view.container.querySelector('[role=status]')?.textContent).toBe('Home couldn’t load this Wayfinder document.');
    expect(view.container.querySelector('form')).toBeNull();
  } finally {
    await view.close();
  }
});
