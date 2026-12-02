// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { AiReport, TaskRun } from '../domain/ai.ts';
import type { Task } from '../domain/workflow.ts';
import { TopicThread } from './topic-thread.tsx';

type Props = Parameters<typeof TopicThread>[0];

const createdAt = '2026-11-30T10:00:00Z';
const session = { nativeUrl: 'paseo://h/host/agent/run', browserUrl: 'https://example.test/agent/run' };
const baseTask: Task = {
  kind: 'task', id: 'target', text: 'Measure hinges', owner: 'ai',
  status: 'open', createdAt, completedAt: null, sourceCaptureId: 'original',
};

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const runTask = vi.fn();
const markTaskDone = vi.fn();

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  history.replaceState(null, '', '/topics/topic');
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  runTask.mockClear();
  markTaskDone.mockClear();
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function show(entries: Props['entries'], overrides: Partial<Props> = {}) {
  await act(() => root.render(createElement(TopicThread, {
    entries, previousVisit: null, busy: false, completingTask: null, startingTask: null,
    navigate: vi.fn(), onRunTask: runTask, onMarkTaskDone: markTaskDone,
    onThink: vi.fn(), onWayfinder: vi.fn(), onStartInitiative: vi.fn(), ...overrides,
  })));
}

test.each([
  ['user task', { owner: 'user' }, false, true, 'You · Open'],
  ['open AI task', {}, true, true, 'AI · Open'],
  ['draft task', { ticketDraft: true }, false, false, 'AI · Open'],
  ['completed task', { status: 'done' }, false, false, 'AI · Done'],
] as const)('shows valid actions for a %s', async (_label, fields, canRun, canComplete, status) => {
  await show([{ ...baseTask, ...fields }]);
  const task = container.querySelector('#task-target')!;
  const buttons = Array.from(task.querySelectorAll('button'), button => button.textContent?.trim());
  expect(task.textContent).toContain(status);
  expect(buttons.includes('Run with AI')).toBe(canRun);
  expect(buttons.includes('Mark done')).toBe(canComplete);
  expect(task.querySelector('a[href="#capture-original"]')?.textContent).toBe('Source Capture');
});

test.each([
  ['awaiting-permission', 'Awaiting permission in Paseo', false],
  ['unfinished', 'AI run unfinished', true],
  ['completed', null, false],
] as const)('shows the session and correct retry action for %s', async (status, message, canRetry) => {
  const run: TaskRun = { id: 'run', status, session };
  await show([{ ...baseTask, run }]);
  const task = container.querySelector('#task-target')!;
  expect(task.textContent).toContain('AI · Open');
  if (message) expect(task.textContent).toContain(message);
  else expect(task.textContent).not.toContain('Report saved');
  expect(task.querySelector('a[href="' + session.nativeUrl + '"]')?.textContent).toBe('Open in Paseo');
  const actions = Array.from(task.querySelectorAll('button'), button => button.textContent?.trim());
  expect(actions.includes('Run with AI')).toBe(canRetry);
});

test('focuses the linked task and routes actions to the selected task', async () => {
  history.replaceState(null, '', '/topics/topic#task-target');
  const other = { ...baseTask, id: 'other', text: 'Oil hinges' };
  await show([other, baseTask], { startingTask: 'other', completingTask: 'other' });
  const task = container.querySelector('#task-target')!;
  expect(document.activeElement).toBe(task);
  expect(container.querySelector('#task-other')?.textContent).toContain('Starting…');
  expect(container.querySelector('#task-other')?.textContent).toContain('Marking done…');
  const [run, done] = task.querySelectorAll('button');
  expect(run.textContent?.trim()).toBe('Run with AI');
  expect(done.textContent?.trim()).toBe('Mark done');
  run.click();
  done.click();
  expect(runTask).toHaveBeenCalledExactlyOnceWith('target');
  expect(markTaskDone).toHaveBeenCalledExactlyOnceWith('target');
});

test('keeps task actions disabled while the Thread is busy', async () => {
  await show([baseTask], { busy: true });
  container.querySelectorAll<HTMLButtonElement>('#task-target button').forEach(button => button.click());
  expect(container.querySelectorAll('#task-target button:disabled')).toHaveLength(2);
  expect(runTask).not.toHaveBeenCalled();
  expect(markTaskDone).not.toHaveBeenCalled();
});

test('shows only unreviewed reports in Resume summary and keeps ticket links in the Thread', async () => {
  const pending: AiReport = {
    id: 'pending', kind: 'report', topicId: 'topic', title: 'Review measurements', text: 'Done',
    createdAt, reviewedAt: null, session, tickets: [{ label: 'Cut hinges', href: 'https://example.test/ticket' }],
  };
  const reviewed: AiReport = { ...pending, id: 'reviewed', title: 'Earlier report', reviewedAt: createdAt, tickets: undefined };
  await show([reviewed, pending]);
  const summary = container.querySelector('[aria-label="Resume summary"]')!;
  expect(Array.from(summary.querySelectorAll('a'), link => link.getAttribute('href'))).toEqual(['/reports/pending/from-topic']);
  const thread = container.querySelector('[aria-label="Thread"]')!;
  expect(thread.querySelector('a[href="/reports/reviewed/from-topic"]')?.textContent).toBe('Earlier report');
  expect(thread.querySelector('a[href="https://example.test/ticket"]')?.textContent).toBe('Cut hinges');
});
