// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { InitiativeForm, InitiativeSpecAction } from './initiative-controls.tsx';

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function button(name: string) {
  const control = [...container.querySelectorAll('button')].find(item => item.textContent === name);
  expect(control).toBeDefined();
  return control!;
}

test('retries Spec approval and asks for confirmation before drafting', async () => {
  const topic = { id: 'initiative' };
  const fetch = vi.fn().mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json(topic));
  vi.stubGlobal('fetch', fetch);
  const props = {
    topicId: topic.id, onLink: vi.fn(), onApproved: vi.fn(), onApproving: vi.fn(),
    disabled: false, approving: false, onDraft: vi.fn(), draftStarted: false,
  };
  const spec = { reference: 'docs/spec.md', linkedAt: '2026-12-01', approvedAt: null };
  act(() => root.render(createElement(InitiativeSpecAction, { ...props, spec: null })));
  act(() => button('Link a Spec').click());
  expect(props.onLink).toHaveBeenCalledOnce();
  act(() => root.render(createElement(InitiativeSpecAction, { ...props, spec })));
  await act(async () => button('Approve Spec').click());
  expect(container.querySelector('[role=alert]')?.textContent).toContain('Try again.');
  await act(async () => button('Approve Spec').click());
  expect(container.querySelector('[role=alert]')).toBeNull();
  expect(props.onApproved).toHaveBeenCalledWith(topic);
  expect(props.onApproving.mock.calls).toEqual([[true], [false], [true], [false]]);
  const approved = { ...spec, approvedAt: '2026-12-01' };
  act(() => root.render(createElement(InitiativeSpecAction, { ...props, spec: approved })));
  act(() => button('Draft implementation tickets').click());
  expect(props.onDraft).toHaveBeenCalledTimes(0);
  act(() => button('Cancel').click());
  expect(container.textContent).not.toContain('Run with AI');
  act(() => button('Draft implementation tickets').click());
  act(() => button('Run with AI').click());
  expect(props.onDraft).toHaveBeenCalledOnce();
  act(() => root.render(createElement(InitiativeSpecAction, { ...props, spec: approved, draftStarted: true })));
  expect(container.querySelector('button')).toBeNull();
});

test.each([undefined, 'capture'])('saves Initiative or linked Spec fields and recovers from a failed save (%s)', async captureId => {
  const topic = { id: 'initiative' };
  const fetch = vi.fn().mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json(topic));
  vi.stubGlobal('fetch', fetch);
  const onSaved = vi.fn();
  act(() => root.render(createElement(InitiativeForm, { topicId: topic.id, starting: Boolean(captureId), onSaved, onCancel: vi.fn() })));
  container.querySelector<HTMLInputElement>('[name=spec]')!.value = ' docs/spec.md ';
  if (captureId) {
    container.querySelector<HTMLInputElement>('[name=title]')!.value = 'Repair';
    container.querySelector<HTMLTextAreaElement>('[name=summary]')!.value = 'Fix the gate';
  }
  const label = captureId ? 'Start Initiative' : 'Link Spec';
  await act(async () => button(label).click());
  expect(container.querySelector('[role=alert]')?.textContent).toContain('try again.');
  expect(onSaved).toHaveBeenCalledTimes(0);
  await act(async () => button(label).click());
  expect(onSaved).toHaveBeenCalledWith(topic);
  const [url, options] = fetch.mock.lastCall!;
  expect(url).toBe(captureId ? '/api/topics/initiative/initiative' : '/api/topics/initiative/spec');
  expect(JSON.parse(options.body)).toEqual(captureId
    ? { title: 'Repair', summary: 'Fix the gate', specReference: 'docs/spec.md' }
    : { reference: 'docs/spec.md' });
});
