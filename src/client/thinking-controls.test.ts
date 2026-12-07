// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import type { Topic } from '../domain/workflow.ts';
import { AiContextForm } from './thinking-controls.tsx';

const topic: Topic = {
  id: 'topic', title: null, archivedAt: null, lastRevisitedAt: null, captures: [], thread: [], initiative: null,
};

test('Thinking shares selected Topics and retries with the same request ID', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const onStarted = vi.fn();
  const launches: unknown[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/library') return Response.json({
      captures: [{ topicId: 'topic', preview: 'Current Topic' }, { topicId: 'other', title: 'Gate', preview: 'Measure it' }],
      initiatives: [{ topicId: 'initiative', preview: 'Leave private' }],
    });
    expect(url).toBe('/api/topics/topic/thinking');
    launches.push(JSON.parse(String(init?.body)));
    if (launches.length === 1) return Response.json({ message: 'Please retry.' }, { status: 503 });
    return Response.json(topic);
  });
  try {
    await act(async () => root.render(createElement(AiContextForm, { topicId: 'topic', onStarted, onCancel: vi.fn() })));
    expect(container.textContent).not.toContain('Current Topic');
    expect(container.textContent).toContain('Gate · Measure it');
    const [selected, privateTopic] = container.querySelectorAll('input');
    await act(async () => privateTopic.click());
    await act(async () => privateTopic.click());
    await act(async () => selected.click());
    const submit = container.querySelector<HTMLButtonElement>('button[type=submit]')!;
    await act(async () => submit.click());
    expect(container.querySelector('[role=alert]')?.textContent).toBe('Please retry.');
    expect(onStarted).not.toHaveBeenCalled();
    await act(async () => submit.click());
    expect(launches[0]).toEqual({ requestId: expect.any(String), includedTopicIds: ['other'] });
    expect(launches[1]).toEqual(launches[0]);
    expect(onStarted).toHaveBeenCalledWith(topic);
  } finally {
    await act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

test('ordinary task launch tolerates a failed context lookup and submits only once while pending', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const onStarted = vi.fn();
  const onCancel = vi.fn();
  const launch = Promise.withResolvers<Response>();
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/library') return Response.json({}, { status: 503 });
    expect(url).toBe('/api/topics/topic/tasks/task%2Fone/runs');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ includedTopicIds: [] });
    return launch.promise;
  });
  vi.stubGlobal('fetch', fetch);

  try {
    await act(async () => root.render(createElement(AiContextForm, {
      topicId: 'topic', taskId: 'task/one', onStarted, onCancel,
    })));
    expect(container.querySelector('h1')?.textContent).toBe('Run task with AI');
    expect(container.querySelector('[role=alert]')?.textContent).toBe('Home couldn’t load other Topics.');
    expect(container.querySelector('fieldset')).toBeNull();
    const form = container.querySelector('form')!;
    const submit = form.querySelector<HTMLButtonElement>('[type=submit]')!;
    const cancel = form.querySelector<HTMLButtonElement>('[type=button]')!;
    expect(submit.textContent).toBe('Start AI task');
    cancel.click();
    expect(onCancel).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledTimes(1);

    await act(async () => submit.click());
    expect(submit.disabled).toBe(true);
    expect(submit.textContent).toBe('Starting…');
    expect(cancel.disabled).toBe(true);
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(onStarted).not.toHaveBeenCalled();
    await act(async () => launch.resolve(Response.json(topic)));
    expect(onStarted).toHaveBeenCalledExactlyOnceWith(topic);
  } finally {
    await act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
