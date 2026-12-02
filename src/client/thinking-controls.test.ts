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

test('Thinking displays a pending session and the AI owner of a ready proposal', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  const onDecision = vi.fn();
  const render = (thinking: ThinkingSession[]) => act(async () => {
    root.render(createElement(ThinkingResults, { topic: { ...topic, thinking }, busy: false, onDecision }));
  });
  const running: ThinkingSession = {
    id: 'ongoing', captureId: 'first', status: 'awaiting-permission', result: null,
    session: { nativeUrl: 'paseo://agent/one', browserUrl: 'https://paseo.example/agent/one' },
  };
  const ready: ThinkingSession = {
    id: 'proposal', captureId: 'second', status: 'ready', session: null,
    result: { kind: 'task', owner: 'ai', text: 'Draw the proposed layout.' },
  };

  try {
    await render([]);
    expect(container.querySelector('section')).toBeNull();
    await render([running, ready]);
    const [active, proposal] = container.querySelectorAll('section > section');
    expect(active.querySelector('[role=status]')?.textContent).toBe('Awaiting permission in Paseo');
    expect([...active.querySelectorAll('a')].map(link => link.getAttribute('href'))).toEqual([
      '#capture-first', 'paseo://agent/one', 'https://paseo.example/agent/one',
    ]);
    expect(active.querySelector('button')).toBeNull();
    expect(proposal.textContent).toContain('Proposed owner · AI');
    expect(proposal.querySelector('[role=status]')).toBeNull();
    expect(proposal.querySelector('a')?.getAttribute('href')).toBe('#capture-second');
    await render([{ ...ready, result: { kind: 'plan', text: 'Move the cabinet first.' } }]);
    expect(container.textContent).toContain('Move the cabinet first.');
    expect(container.textContent).not.toContain('Proposed owner');
    const approve = container.querySelector('button')!;
    expect(approve.textContent).toBe('Approve plan');
    approve.click();
    expect(onDecision).toHaveBeenCalledExactlyOnceWith('proposal', 'accept');
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
