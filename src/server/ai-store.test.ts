import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Task } from '../domain/workflow.ts';
import { FakePaseo } from './fake-paseo.ts';
import { WorkflowStore } from './workflow-store.ts';

const now = '2026-12-02T10:00:00.000Z';
const later = '2026-12-02T11:00:00.000Z';
const project = { repository: 'C:/Gate', projectId: 'gate', resultDirectory: 'C:/Reports' };
let store: WorkflowStore;
let paseo: FakePaseo;

beforeEach(() => {
  store = new WorkflowStore(':memory:');
  paseo = new FakePaseo();
});
afterEach(() => store.close());

function task(owner: Task['owner'] = 'ai', capture = 'The garden gate sticks') {
  const saved = store.saveCapture(capture, randomUUID(), now);
  if (saved.status !== 'created') throw new Error('Expected a new Topic');
  const added = store.addTask(saved.topic.id, 'Compare hinges', owner, randomUUID(), now);
  if (added?.status !== 'created') throw new Error('Expected a new task');
  const entry = added.topic.thread.find((entry): entry is Task => entry.kind === 'task');
  if (!entry) throw new Error('Expected a task in the Thread');
  return { topic: added.topic, entry };
}

function begin({ topic, entry } = task(), config = project) {
  const result = store.ai.begin(topic, entry, config, now);
  if (result.status !== 'created') throw new Error('Expected a new AI run');
  return result.run;
}

async function bind(run: ReturnType<typeof begin>) {
  return store.ai.bindLaunch(run, await paseo.hostId(), await paseo.defaultModel());
}

it.each(['user-owned', 'completed', 'different Topic'])('rejects a %s task before reserving a workspace', state => {
  const selected = task(state === 'user-owned' ? 'user' : 'ai');
  if (state === 'completed') store.completeTask(selected.topic.id, selected.entry.id, now);
  const topic = state === 'different Topic' ? task().topic : selected.topic;
  expect(store.ai.begin(topic, selected.entry, project, now)).toEqual({ status: 'ineligible' });
  expect(store.ai.workspace(topic.id)).toBeUndefined();
  expect(store.ai.recoverableRuns()).toEqual([]);
});

it.each(['starting', 'running', 'unfinished before dispatch', 'unfinished after dispatch'])(
  'chooses the correct run to submit when the saved run is %s', async state => {
    const selected = task();
    const run = begin(selected);
    if (state !== 'starting') {
      const bound = await bind(run);
      if (state !== 'unfinished before dispatch') {
        await paseo.launch(bound);
        store.ai.confirmSession(bound);
      }
      if (state.startsWith('unfinished')) store.ai.failTurn(run.id, 'failed');
    }
    const next = store.ai.begin(selected.topic, selected.entry, project, later);
    if (state === 'unfinished after dispatch') {
      expect(next).toMatchObject({ status: 'created', run: { workspaceId: run.workspaceId, status: 'starting' } });
      expect(store.ai.recoverableRuns(selected.entry.id).map(run => run.id)).not.toContain(run.id);
    } else {
      expect(next).toMatchObject({ status: 'existing', run: { id: run.id } });
      expect(store.ai.recoverableRuns(selected.entry.id).map(run => run.id)).toEqual([run.id]);
    }
  },
);

it('persists the selected context, workspace title and report-file destination', () => {
  const selected = task();
  const related = task('ai', 'Use 75 mm hinges');
  const topic = store.renameTopic(selected.topic.id, 'Gate repair')!;
  const result = store.ai.begin(topic, selected.entry, project, now, [related.topic]);
  if (result.status !== 'created') throw new Error('Expected a new AI run');
  const { run } = result;
  expect(run).toMatchObject({ status: 'starting', hostId: null, dispatched: 0, sessionConfirmed: 0,
    resultPath: join(project.resultDirectory, run.id + '.json') });
  expect(JSON.parse(run.context)).toMatchObject({
    selectedTaskId: selected.entry.id,
    currentTopic: { id: topic.id, title: 'Gate repair' },
    includedTopics: [{ id: related.topic.id, thread: [{ text: 'Use 75 mm hinges' }, { text: 'Compare hinges' }] }],
  });
  expect(store.ai.workspace(topic.id)).toMatchObject({ title: 'Gate repair', workspaceId: expect.stringMatching(/^wks_[0-9a-f]{16}$/) });
  expect(store.ai.recoverableRuns(selected.entry.id)).toEqual([run]);
});

it('uses the original Capture for an untitled workspace and binds it to its owning host', async () => {
  const selected = task('ai', 'A'.repeat(100));
  const run = begin(selected);
  expect(store.ai.workspace(selected.topic.id)?.title).toBe('A'.repeat(80));
  const launch = await bind(run);
  expect(store.ai.taskRun(selected.entry.id)).toEqual({ id: run.id, status: 'starting', session: null });
  expect(() => store.ai.bindLaunch(run, 'another-host', launch.model)).toThrow('The Topic belongs to a different Paseo host.');
  expect(store.ai.recoverableRuns(selected.entry.id)).toMatchObject([{ hostId: launch.hostId, model: launch.model }]);
  store.ai.confirmSession(launch);
  expect(store.ai.taskRun(selected.entry.id)).toMatchObject({
    status: 'running', session: { nativeUrl: 'paseo://h/local%20pc/agent/' + run.agentId },
  });
});

it('keeps checked and failed turns out of report recovery while preserving other successful turns', async () => {
  const run = await bind(begin());
  const other = begin();
  for (const turn of ['earliest', 'checked', 'failed', 'latest']) store.ai.recordSuccessfulTurn(run.id, turn);
  store.ai.recordSuccessfulTurn(other.id, 'failed');
  store.ai.checkSuccessfulTurn(run.id, 'checked');
  expect(store.ai.checkedDraftTurns(run.id)).toEqual(['checked']);
  expect(store.ai.uncheckedSuccessfulTurns(run.id)).toEqual(['latest', 'failed', 'earliest']);
  store.ai.failTurn(run.id, 'failed');
  expect(store.ai.uncheckedSuccessfulTurns(run.id)).toEqual(['latest', 'earliest']);
  expect(store.ai.uncheckedSuccessfulTurns(other.id)).toEqual(['failed']);
  store.ai.setStatus(run.id, 'awaiting-reply');
  expect(store.ai.taskRun(run.taskId)?.status).toBe('unfinished');
  expect(store.ai.canRecoverSidecar(run.id)).toBe(false);
});

it.each(['wrong host', 'wrong agent', 'completed task', 'duplicate report'])(
  'reports an unsuccessful acceptance for a %s', async fault => {
    const run = await bind(begin());
    if (fault === 'completed task') store.completeTask(run.topicId, run.taskId, now);
    if (fault === 'duplicate report') expect(store.ai.acceptReport(run, 'first', 'Verified result', now)).toBe(true);
    const candidate = {
      ...run,
      hostId: fault === 'wrong host' ? 'another-host' : run.hostId,
      agentId: fault === 'wrong agent' ? randomUUID() : run.agentId,
    };
    expect(store.ai.acceptReport(candidate, 'retry', 'Stale result', later)).toBe(false);
    expect(store.ai.pendingReports().map(report => report.text)).toEqual(fault === 'duplicate report' ? ['Verified result'] : []);
  },
);

it('lists unread reports only for active Topics and retains the original review timestamp', async () => {
  const first = await bind(begin());
  const second = await bind(begin());
  expect(store.ai.acceptReport(first, 'first', 'Use brass', now)).toBe(true);
  expect(store.ai.acceptReport(second, 'second', 'Use paint', later)).toBe(true);
  expect(store.ai.pendingReports().map(report => report.id)).toEqual([second.id, first.id]);
  store.setTopicArchived(second.topicId, later);
  expect(store.ai.pendingReports().map(report => report.id)).toEqual([first.id]);
  expect(store.ai.report(second.id)?.text).toBe('Use paint');
  store.setTopicArchived(second.topicId, null);
  expect(store.ai.reviewReport(first.id, now)).toBe(true);
  expect(store.ai.reviewReport(first.id, later)).toBe(true);
  expect(store.ai.report(first.id)?.reviewedAt).toBe(now);
  expect(store.ai.pendingReports().map(report => report.id)).toEqual([second.id]);
});

it('persists a dedicated draft workspace and resolves only saved ticket references', async () => {
  const { topic, entry } = task();
  const ordinary = begin({ topic, entry });
  const result = store.ai.beginTicketDraft(topic, 'spec.md', project, now, true);
  if (result.status !== 'created') throw new Error('Expected a draft run');
  const { run } = result;
  expect(run).toMatchObject({ task: 'Draft implementation tickets', context: '', resultPath: null,
    workspaceId: expect.stringMatching(/^wks_[0-9a-f]{16}$/), ticketDraft: { specReference: 'spec.md', repository: project.repository } });
  expect(run.workspaceId).not.toBe(ordinary.workspaceId);
  expect(store.ai.isTicketDraftTask(run.taskId)).toBe(true);
  expect(store.ai.isTicketDraftTask(entry.id)).toBe(false);
  const launch = store.ai.bindLaunch(run, 'draft-host', await paseo.defaultModel());
  expect(store.ai.workspace(topic.id)?.hostId).toBeNull();
  store.ai.confirmSession(launch);
  store.ai.failTurn(run.id, 'failed');
  expect(store.ai.beginTicketDraft(topic, 'spec.md', project, later, true)).toMatchObject({ status: 'existing', run: { id: run.id } });
  expect(store.ai.ticketReference(run.id, 0)).toBeNull();
  expect(store.ai.acceptReport(launch, 'approved', 'Published 1 implementation ticket.', later, ['tickets/hinges.md'])).toBe(true);
  expect(store.ai.ticketReference(run.id, 0)).toEqual({ repository: project.repository, reference: 'tickets/hinges.md' });
  expect(store.ai.ticketReference(run.id, 1)).toBeNull();
  expect(store.ai.ticketReference(ordinary.id, 0)).toBeNull();
});
