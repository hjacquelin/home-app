// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AiReport } from '../domain/ai.ts';
import { ReportScreen } from './ai-reports.tsx';

const report: AiReport = {
  id: 'report-id', kind: 'report', topicId: 'garden/gate', title: 'Compare hinges',
  text: '**Use brass.**', createdAt: '2026-12-01T10:00:00Z', reviewedAt: null,
  session: { nativeUrl: 'paseo://h/host/agent/agent', browserUrl: 'https://app.paseo.sh/h/host/agent/agent' },
};
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
});

afterEach(async () => {
  await act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function renderReport(fetchResponse: typeof fetch, fromTopic = false) {
  vi.stubGlobal('fetch', fetchResponse);
  const navigate = vi.fn();
  await act(async () => root.render(createElement(ReportScreen, { id: report.id, fromTopic, navigate })));
  return navigate;
}

it.each([
  { fromTopic: false, href: '/home', back: 'Back to Home' },
  { fromTopic: true, href: '/topics/garden%2Fgate', back: 'Back to Topic' },
])('retries a failed review and returns to $href after saving', async ({ fromTopic, href, back }) => {
  let finishReview!: (response: Response) => void;
  let reviews = 0;
  const navigate = await renderReport(async (url, init) => {
    if (url === '/api/reports/report-id') return Response.json({ ...report, topicArchived: false });
    expect(url).toBe('/api/reports/report-id/review');
    expect(init?.method).toBe('POST');
    if (++reviews === 1) return new Promise(resolve => { finishReview = resolve; });
    return new Response(null, { status: 204 });
  }, fromTopic);
  expect(document.querySelector('article strong')?.textContent).toBe('Use brass.');
  expect(Array.from(document.querySelectorAll('a')).find(link => link.textContent === back)?.getAttribute('href')).toBe(href);
  expect(document.body.textContent).toContain(back);
  expect(document.body.textContent).toContain('Awaiting review');
  const button = document.querySelector('button')!;
  expect(button.textContent).toBe('Mark as reviewed');
  await act(async () => button.click());
  expect(button.disabled).toBe(true);
  expect(button.textContent).toBe('Marking reviewed…');
  await act(async () => finishReview(new Response(null, { status: 500 })));
  expect(navigate).not.toHaveBeenCalled();
  expect(document.querySelector('[role=alert]')?.textContent).toContain('Try again.');
  expect(button.disabled).toBe(false);
  await act(async () => button.click());
  expect(document.querySelector('[role=alert]')).toBeNull();
  expect(navigate).toHaveBeenCalledExactlyOnceWith(href);
});

it.each([
  { reviewedAt: null, topicArchived: true, status: 'Awaiting review' },
  { reviewedAt: '2026-12-01T11:00:00Z', topicArchived: false, status: 'Reviewed' },
])('shows $status for review timestamp $reviewedAt', async ({ reviewedAt, topicArchived, status }) => {
  await renderReport(async () => Response.json({ ...report, reviewedAt, topicArchived }));
  expect(document.querySelector('.muted')?.textContent).toBe(status);
  expect(document.querySelector('button')?.disabled).toBe(topicArchived ? true : undefined);
});

it('shows a loading status until the request fails and leaves a way back Home', async () => {
  let finishLoad!: (response: Response) => void;
  await renderReport(() => new Promise(resolve => { finishLoad = resolve; }), true);
  expect(document.querySelector('[role=status]')?.textContent).toBe('Loading report…');
  await act(async () => finishLoad(new Response(null, { status: 404 })));
  expect(document.querySelector('[role=status]')).toBeNull();
  expect(document.querySelector('[role=alert]')?.textContent).toContain('couldn’t load');
  expect(document.querySelector('a')?.getAttribute('href')).toBe('/home');
});
