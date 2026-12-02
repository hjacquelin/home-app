// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import type { ThinkingSession } from '../domain/thinking.ts';
import type { Topic } from '../domain/workflow.ts';
import { AiContextForm, ThinkingResults } from './thinking-controls.tsx';

const topic: Topic = {
  id: 'topic', title: null, archivedAt: null, lastRevisitedAt: null, captures: [], thread: [], initiative: null,
};

test('only actionable Thinking results expose explicit approval and decline', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  const onDecision = vi.fn();
  const session: ThinkingSession = { id: 'run', captureId: 'original', status: 'ready', session: null, result: null };
  const withThinking: Topic = { ...topic, thinking: [session] };
  const render = (result: ThinkingSession['result'], busy = false) => act(() => {
    session.result = result;
    root.render(createElement(ThinkingResults, { topic: withThinking, busy, onDecision }));
  });
  try {
    await render({ kind: 'question', text: 'Which hinge?' });
    expect(container.textContent).toContain('Which hinge?');
    expect(container.querySelectorAll('button')).toHaveLength(0);
    await render({ kind: 'task', text: 'Measure the hinge.', owner: 'user' }, true);
    expect(container.querySelectorAll('button:disabled')).toHaveLength(2);
    await render({ kind: 'task', text: 'Measure the hinge.', owner: 'user' });
    const [approve, decline] = container.querySelectorAll('button');
    expect(approve.textContent?.trim()).toBe('Approve task');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('#capture-original');
    expect(onDecision).not.toHaveBeenCalled();
    approve.click();
    decline.click();
    expect(onDecision.mock.calls).toEqual([['run', 'accept'], ['run', 'decline']]);

    withThinking.thread = [
      { kind: 'task', id: 'other-task', owner: 'user', status: 'open', text: 'Paint the gate.', createdAt: '', completedAt: null },
      { kind: 'task', id: 'hinge-task', owner: 'user', status: 'open', text: 'Measure the old hinge.', createdAt: '', completedAt: null },
    ];
    await render({ kind: 'completion', taskId: 'hinge-task', text: 'The hinge is 60 mm wide.' });
    const taskLink = container.querySelector('a[href="#task-hinge-task"]');
    expect(taskLink?.textContent).toBe('Measure the old hinge.');
    expect(container.querySelector('a[href="#task-other-task"]')).toBeNull();
    expect(container.textContent).toContain('The hinge is 60 mm wide.');
    expect(container.querySelector('button')?.textContent).toBe('Accept completion');
    expect(onDecision).toHaveBeenCalledTimes(2);
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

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
    expect(url).toBe('/api/topics/topic/captures/source/thinking');
    launches.push(JSON.parse(String(init?.body)));
    if (launches.length === 1) return Response.json({ message: 'Please retry.' }, { status: 503 });
    return Response.json(topic);
  });
  try {
    await act(async () => root.render(createElement(AiContextForm, { topicId: 'topic', captureId: 'source', onStarted, onCancel: vi.fn() })));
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
