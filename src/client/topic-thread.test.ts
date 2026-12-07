// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { AiReport, TaskRun } from '../domain/ai.ts';
import type { ThinkingRun } from '../domain/thinking.ts';
import type { Task } from '../domain/workflow.ts';
import { TopicThread } from './topic-thread.tsx';

type Props = Parameters<typeof TopicThread>[0];

const createdAt = '2026-11-30T10:00:00Z';
const session = { nativeUrl: 'paseo://h/host/agent/run', browserUrl: 'https://example.test/agent/run' };
const baseTask: Task = {
  kind: 'task', id: 'target', text: 'Measure hinges', owner: 'ai',
  status: 'open', createdAt, completedAt: null, sourceCaptureId: 'original',
};

const baseRun: ThinkingRun = {
  kind: 'thinking-run', id: 'run', createdAt, captureId: 'original',
  status: 'ready', session: null, result: null, decision: null, taskId: null,
};

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const runTask = vi.fn();
const markTaskDone = vi.fn();
const decide = vi.fn();

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  history.replaceState(null, '', '/topics/topic');
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  runTask.mockClear();
  markTaskDone.mockClear();
  decide.mockClear();
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function show(entries: Props['entries'], overrides: Partial<Props> = {}) {
  await act(() => root.render(createElement(TopicThread, {
    entries, previousVisit: null, busy: false, completingTask: null, startingTask: null,
    navigate: vi.fn(), onRunTask: runTask, onMarkTaskDone: markTaskDone, onDecision: decide,
    ...overrides,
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

test('labels a pending thinking run as a run and keeps its status', async () => {
  const running: ThinkingRun = {
    ...baseRun, status: 'awaiting-permission',
    session: { nativeUrl: 'paseo://agent/one', browserUrl: 'https://paseo.example/agent/one' },
  };
  await show([running]);
  const entry = container.querySelector('li.thinking-run')!;
  expect(entry.querySelector('strong')?.textContent).toBe('AI thinking run');
  expect(entry.textContent).not.toContain('AI thinking report');
  expect(entry.querySelector('[role=status]')?.textContent).toBe('Awaiting permission in Paseo');
  expect(Array.from(entry.querySelectorAll('a'), link => link.getAttribute('href'))).toEqual([
    '#capture-original', 'paseo://agent/one', 'https://paseo.example/agent/one',
  ]);
  expect(entry.querySelector('button')).toBeNull();
});

test('exposes approval and decline only for actionable AI thinking results', async () => {
  await show([{ ...baseRun, result: { kind: 'question', text: 'Which hinge?' } }]);
  let entry = container.querySelector('li.thinking-run')!;
  expect(entry.textContent).toContain('Which hinge?');
  expect(entry.querySelectorAll('button')).toHaveLength(0);

  await show([{ ...baseRun, captureId: null, result: { kind: 'task', text: 'Measure the hinge.', owner: 'user' } }], { busy: true });
  entry = container.querySelector('li.thinking-run')!;
  expect(entry.textContent).toContain('Proposed owner · You');
  expect(entry.querySelectorAll('button:disabled')).toHaveLength(2);

  await show([{ ...baseRun, captureId: null, result: { kind: 'task', text: 'Measure the hinge.', owner: 'user' } }]);
  entry = container.querySelector('li.thinking-run')!;
  const [approve, decline] = entry.querySelectorAll('button');
  expect(approve.textContent?.trim()).toBe('Approve task');
  approve.click();
  decline.click();
  expect(decide.mock.calls).toEqual([['run', 'accept'], ['run', 'decline']]);

  await show([
    { ...baseTask, id: 'other-task', text: 'Paint the gate.' },
    { ...baseTask, id: 'hinge-task', text: 'Measure the old hinge.' },
    { ...baseRun, captureId: null, result: { kind: 'completion', taskId: 'hinge-task', text: 'The hinge is 60 mm wide.' } },
  ]);
  entry = container.querySelector('li.thinking-run')!;
  expect(entry.querySelector('a[href="#task-hinge-task"]')?.textContent).toBe('Measure the old hinge.');
  expect(entry.querySelector('a[href="#task-other-task"]')).toBeNull();
  expect(entry.textContent).toContain('The hinge is 60 mm wide.');
  expect(entry.querySelector('button')?.textContent).toBe('Accept completion');
});

test('replaces the approval controls with a link to the accepted task and keeps the proposed owner visible', async () => {
  await show([
    baseTask,
    { ...baseRun, captureId: null, taskId: 'target', decision: 'accept',
      result: { kind: 'task', text: 'Measure the hinge.', owner: 'ai' } },
  ]);
  const entry = container.querySelector('li.thinking-run')!;
  expect(entry.textContent).toContain('Measure the hinge.');
  expect(entry.querySelector('a[href="#task-target"]')?.textContent).toBe('View approved task');
  expect(entry.textContent).toContain('Proposed owner · AI');
  expect(entry.querySelector('button')).toBeNull();
});

test('omits the approved task link when the task entry is gone', async () => {
  await show([
    { kind: 'reflection', id: 'gone', text: 'Not the task.', createdAt },
    { ...baseTask, id: 'other' },
    { ...baseRun, captureId: null, taskId: 'gone', decision: 'accept',
      result: { kind: 'task', text: 'Measure the hinge.', owner: 'ai' } },
  ]);
  const entry = container.querySelector('li.thinking-run')!;
  expect(entry.querySelector('a[href="#task-gone"]')).toBeNull();
  expect(entry.querySelector('button')).toBeNull();
});

test('keeps a declined report in place without controls or approval links and keeps the proposed owner visible', async () => {
  await show([
    baseTask,
    { ...baseRun, captureId: null, taskId: 'target', decision: 'decline',
      result: { kind: 'task', text: 'Measure the hinge.', owner: 'ai' } },
  ]);
  const entry = container.querySelector('li.thinking-run')!;
  expect(entry.textContent).toContain('Measure the hinge.');
  expect(entry.querySelector('a[href="#task-target"]')).toBeNull();
  expect(entry.textContent).toContain('Proposed owner · AI');
  expect(entry.querySelector('button')).toBeNull();
});

test('links an accepted plan proposal to its plan entry', async () => {
  await show([
    { kind: 'plan', id: 'run', text: 'Measure before replacing.', createdAt, sourceCaptureId: null },
    { ...baseRun, captureId: null, decision: 'accept',
      result: { kind: 'plan', text: 'Measure the hinge, then choose a replacement.' } },
  ]);
  const entry = container.querySelector('li.thinking-run')!;
  expect(entry.textContent).toContain('Measure the hinge, then choose a replacement.');
  expect(entry.querySelector('a[href="#plan-run"]')?.textContent).toBe('View approved plan');
  expect(entry.querySelector('button')).toBeNull();
  expect(container.querySelector('li.plan')?.textContent).toContain('Measure before replacing.');
});

test('renders an approved plan and its thinking run sharing an id without duplicate key warnings', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  await show([
    { kind: 'plan', id: 'run', text: 'Measure before replacing.', createdAt, sourceCaptureId: null },
    { ...baseRun, captureId: null, decision: 'accept',
      result: { kind: 'plan', text: 'Measure the hinge, then choose a replacement.' } },
  ]);
  // Reconcile a second render (e.g. after reload) over the same shared-id entries.
  await show([
    { kind: 'plan', id: 'run', text: 'Measure before replacing.', createdAt, sourceCaptureId: null },
    { ...baseRun, captureId: null, decision: 'accept',
      result: { kind: 'plan', text: 'Measure the hinge, then choose a replacement.' } },
  ]);
  const duplicateKeyWarnings = errors.mock.calls
    .map(call => call.join(' '))
    .filter(message => message.includes('unique') && message.includes('key'));
  expect(duplicateKeyWarnings).toEqual([]);
  errors.mockRestore();
  // Both entries stay in the Thread and the run link still resolves to the plan anchor.
  expect(container.querySelectorAll('li.plan')).toHaveLength(1);
  expect(container.querySelectorAll('li.thinking-run')).toHaveLength(1);
  expect(container.querySelector('li.thinking-run a[href="#plan-run"]')).not.toBeNull();
  expect(container.querySelector('#plan-run')?.textContent).toContain('Measure before replacing.');
});

test('omits the plan link when no plan entry matches the run', async () => {
  await show([
    { kind: 'reflection', id: 'run', text: 'Not the plan.', createdAt },
    { kind: 'plan', id: 'other-plan', text: 'An earlier plan.', createdAt, sourceCaptureId: null },
    { ...baseRun, captureId: null, decision: 'accept', result: { kind: 'plan', text: 'Measure the hinge.' } },
  ]);
  const entry = container.querySelector('li.thinking-run')!;
  expect(entry.querySelector('a[href^="#plan-"]')).toBeNull();
  expect(entry.querySelector('button')).toBeNull();
});

test('keeps an accepted completion linked to its task without an approval link', async () => {
  await show([
    baseTask,
    { kind: 'plan', id: 'run', text: 'An unrelated plan.', createdAt, sourceCaptureId: null },
    { ...baseRun, captureId: null, decision: 'accept', taskId: 'target',
      result: { kind: 'completion', taskId: 'target', text: 'The hinge is 60 mm wide.' } },
  ]);
  const entry = container.querySelector('li.thinking-run')!;
  expect(entry.querySelector('a[href="#task-target"]')?.textContent).toBe('Measure hinges');
  expect(entry.querySelector('a[href^="#plan-"]')).toBeNull();
  expect(entry.querySelector('button')).toBeNull();
});

test('focuses a linked plan entry after navigation', async () => {
  history.replaceState(null, '', '/topics/topic#plan-run');
  await show([
    { kind: 'plan', id: 'run', text: 'Measure before replacing.', createdAt, sourceCaptureId: null },
    { ...baseRun, captureId: null, decision: 'accept', result: { kind: 'plan', text: 'Measure the hinge.' } },
  ]);
  expect(document.activeElement).toBe(container.querySelector('#plan-run'));
});

test('labels AI-owned thinking proposals and hides status once a run is ready', async () => {
  await show([{ ...baseRun, captureId: null, result: { kind: 'task', text: 'Measure the hinge.', owner: 'ai' } }]);
  const entry = container.querySelector('li.thinking-run')!;
  expect(entry.textContent).toContain('Proposed owner · AI');
  expect(entry.querySelector('[role=status]')).toBeNull();
});

test('links a completed thinking run to its task entry, not an earlier entry with the same id', async () => {
  await show([
    { kind: 'reflection', id: 'hinge-task', text: 'Not the task.', createdAt },
    { ...baseTask, id: 'hinge-task', text: 'Measure the old hinge.' },
    { ...baseRun, captureId: null, result: { kind: 'completion', taskId: 'hinge-task', text: 'The hinge is 60 mm wide.' } },
  ]);
  const entry = container.querySelector('li.thinking-run')!;
  expect(entry.querySelector('a[href="#task-hinge-task"]')?.textContent).toBe('Measure the old hinge.');
});

test('shows an unfinished AI thinking run status inside its Thread entry', async () => {
  await show([{ ...baseRun, status: 'unfinished', captureId: null }]);
  const entry = container.querySelector('li.thinking-run')!;
  expect(entry.querySelector('strong')?.textContent).toBe('AI thinking run');
  expect(entry.textContent).not.toContain('AI thinking report');
  expect(entry.querySelector('[role=status]')?.textContent).toBe('AI run unfinished');
  expect(entry.querySelector('button')).toBeNull();
});

test('labels a thinking entry as an AI thinking report once the AI has responded', async () => {
  await show([{ ...baseRun, result: { kind: 'question', text: 'Which hinge?' } }]);
  const entry = container.querySelector('li.thinking-run')!;
  expect(entry.querySelector('strong')?.textContent).toBe('AI thinking report');
  expect(entry.textContent).toContain('Which hinge?');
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

test('groups runs without a start time under an Earlier runs heading', async () => {
  const legacy = { ...baseRun, id: 'legacy-run', createdAt: null };
  await show([legacy, { ...baseRun, id: 'dated-run' }]);
  const group = container.querySelector('.thread-group');
  expect(group?.textContent).toBe('Earlier runs · start time unknown');
  const items = Array.from(container.querySelectorAll('.timeline > li'));
  expect(items[0]).toBe(group);
  // The undated entry carries no timestamp; dated entries keep theirs.
  expect(items[1]?.querySelector('time')).toBeNull();
  expect(items[2]?.querySelector('time')).not.toBeNull();
});

test('does not show the Earlier runs heading when every entry has a start time', async () => {
  await show([{ ...baseRun }]);
  expect(container.querySelector('.thread-group')).toBeNull();
});

test('keeps the resume summary valid when the latest entry has no start time', async () => {
  await show([{ ...baseRun, id: 'legacy-run', createdAt: null }]);
  const latest = container.querySelector('.resume-summary .muted');
  expect(latest?.textContent).toBe('Latest addition · AI thinking run');
  expect(container.textContent).not.toContain('1970');
});
