import { useEffect } from 'react';
import { reportPath, runStatuses, SessionLinks } from './ai-reports.tsx';
import type { ThreadEntry } from '../domain/workflow.ts';
import { SpecLink } from './initiative-controls.tsx';
import { PageLink, type Navigate } from './page-link.tsx';
import { ProposalDecision } from './thinking-controls.tsx';

import { WayfinderSession, wayfinderPath } from './wayfinder.tsx';
import type { WayfinderRun } from '../domain/wayfinder.ts';

const labels: Record<ThreadEntry['kind'], string> = {
  'original-capture': 'Original Capture',
  capture: 'Capture',
  reflection: 'Reflection',
  takeaway: 'Takeaway',
  task: 'Task',
  plan: 'Plan',
  report: 'AI report',
  'initiative-started': 'Initiative started',
  'initiative-linked': 'Initiative started',
  'spec-linked': 'Spec linked',
  'wayfinder-map': 'Wayfinder map',
  'thinking-run': 'AI thinking run',
};

// A thinking entry is an AI thinking report once the AI has returned its response;
// before that it is still a run, and its status line carries the progress or failure.
function entryLabel(entry: ThreadEntry): string {
  return entry.kind === 'thinking-run' && entry.result ? 'AI thinking report' : labels[entry.kind];
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function entryAnchor(entry: ThreadEntry): string | undefined {
  switch (entry.kind) {
    case 'task': return 'task-' + entry.id;
    case 'plan': return 'plan-' + entry.id;
    case 'original-capture':
    case 'capture': return 'capture-' + entry.id;
  }
}

interface ThreadActions {
  completingTask: string | null;
  busy: boolean;
  startingTask: string | null;
  onRunTask: (taskId: string) => void;
  onMarkTaskDone: (taskId: string) => void;
  onDecision: (id: string, decision: 'accept' | 'decline') => void;
  wayfinder: WayfinderRun[];
}

interface ThreadProps extends Omit<ThreadActions, 'wayfinder'> {
  entries: ThreadEntry[];
  previousVisit: string | null;
  navigate: Navigate;
  wayfinder?: WayfinderRun[];
}

type EntryOf<Kind extends ThreadEntry['kind']> = Extract<ThreadEntry, { kind: Kind }>;

function ReportEntry({ entry }: { entry: EntryOf<'report'> }) {
  return (
    <>
      <a className="button preview" href={reportPath(entry.id, true)}>{entry.title}</a>
      {entry.tickets?.map(ticket => (
        <a key={ticket.href} className="button preview" href={ticket.href} target="_blank" rel="noreferrer">{ticket.label}</a>
      ))}
      <p className="muted">{entry.reviewedAt ? 'Reviewed' : 'Awaiting review'}</p>
    </>
  );
}

function InitiativeLinks({ entry, navigate }: Pick<ThreadProps, 'navigate'> & { entry: EntryOf<'initiative-started' | 'initiative-linked' | 'spec-linked'> }) {
  return (
    <div className="actions">
      {entry.kind === 'initiative-started' && entry.sourceTopicId && (
        <PageLink className="button" href={`/topics/${entry.sourceTopicId}`} navigate={navigate}>Source Topic</PageLink>
      )}
      {entry.kind === 'initiative-linked' && (
        <PageLink className="button" href={'/topics/' + entry.initiativeTopicId} navigate={navigate}>{entry.text}</PageLink>
      )}
      {entry.specReference && <SpecLink topicId={entry.initiativeTopicId} reference={entry.specReference} />}
    </div>
  );
}

function TaskActions({ entry, startingTask, completingTask, busy, onRunTask, onMarkTaskDone }:
  Pick<ThreadActions, 'startingTask' | 'completingTask' | 'busy' | 'onRunTask' | 'onMarkTaskDone'> & { entry: EntryOf<'task'> }) {
  const canEdit = !entry.ticketDraft && entry.status === 'open';
  return (
    <>
      <p className="muted">{entry.owner === 'user' ? 'You' : 'AI'} · {entry.status === 'open' ? 'Open' : 'Done'}</p>
      {entry.run && entry.run.status !== 'completed' && (
        <p className="muted">{runStatuses[entry.run.status]}</p>
      )}
      {entry.run?.session && <SessionLinks session={entry.run.session} />}
      {canEdit && entry.owner === 'ai' && (!entry.run || entry.run.status === 'unfinished') && (
        <button type="button" disabled={busy} onClick={() => onRunTask(entry.id)}>
          {startingTask === entry.id ? 'Starting…' : 'Run with AI'}
        </button>
      )}
      {canEdit && (
        <button
          type="button"
          aria-label={'Mark done for ' + entry.text}
          onClick={() => onMarkTaskDone(entry.id)}
          disabled={busy}
        >
          {completingTask === entry.id ? 'Marking done…' : 'Mark done'}
        </button>
      )}
    </>
  );
}

function approvedTarget(entry: EntryOf<'thinking-run'>, entries: ThreadEntry[]) {
  if (entry.decision !== 'accept' || !entry.result) return null;
  if (entry.result.kind === 'task' && entry.taskId) {
    return entries.some(candidate => candidate.kind === 'task' && candidate.id === entry.taskId)
      ? { href: '#task-' + entry.taskId, label: 'View approved task' } : null;
  }
  // An accepted plan keeps the id of the thinking run that proposed it, so this resolves
  // to the plan entry anchored at #plan-<runId> in the Thread.
  if (entry.result.kind === 'plan' &&
    entries.some(candidate => candidate.kind === 'plan' && candidate.id === entry.id)) {
    return { href: '#plan-' + entry.id, label: 'View approved plan' };
  }
  return null;
}

function ThinkingRunEntry({ entry, entries, busy, onDecision }: {
  entry: EntryOf<'thinking-run'>;
  entries: ThreadEntry[];
  busy: boolean;
  onDecision: (id: string, decision: 'accept' | 'decline') => void;
}) {
  const result = entry.result;
  const task = result?.kind === 'completion'
    ? entries.find((candidate): candidate is Extract<ThreadEntry, { kind: 'task' }> =>
        candidate.kind === 'task' && candidate.id === result.taskId)
    : null;
  const approved = approvedTarget(entry, entries);
  return <>
    {entry.captureId && <SourceCapture id={entry.captureId} />}
    {result && <p className="wording">{result.text}</p>}
    {result?.kind === 'task' && <p className="muted">Proposed owner · {result.owner === 'ai' ? 'AI' : 'You'}</p>}
    {task && <a href={'#task-' + task.id}>{task.text}</a>}
    {approved && <a href={approved.href}>{approved.label}</a>}
    {entry.status !== 'ready' && <p role="status">{runStatuses[entry.status]}</p>}
    {entry.session && <SessionLinks session={entry.session} />}
    {entry.decision === null &&
      <ProposalDecision result={result} busy={busy} onDecision={decision => onDecision(entry.id, decision)} />}
  </>;
}

function EntryContent({ entry }: { entry: ThreadEntry }) {
  switch (entry.kind) {
    case 'report':
      return <ReportEntry entry={entry} />;
    case 'initiative-linked':
    case 'wayfinder-map':
    case 'thinking-run':
      return null;
    case 'original-capture':
    case 'capture':
      return <>
        <p data-testid={entry.kind === 'original-capture' ? 'original-capture' : undefined} className="wording">{entry.text}</p>
      </>;
    default:
      return <p className="wording">{entry.text}</p>;
  }
}

function SourceCapture({ id }: { id: string }) {
  return <a href={'#capture-' + id}>Source Capture</a>;
}

function EntryLinks({ entry, navigate }: { entry: ThreadEntry; navigate: Navigate }) {
  switch (entry.kind) {
    case 'wayfinder-map':
      return <div className="actions">
        <a className="button" href={wayfinderPath(entry.id)}>{entry.text}</a>
        {entry.sourceCaptureId && <SourceCapture id={entry.sourceCaptureId} />}
      </div>;
    case 'plan':
    case 'task':
      return entry.sourceCaptureId && <SourceCapture id={entry.sourceCaptureId} />;
    case 'thinking-run':
      return null;
    case 'initiative-started':
    case 'initiative-linked':
    case 'spec-linked':
      return <InitiativeLinks entry={entry} navigate={navigate} />;
  }
}

export function TopicThread({ entries, previousVisit, navigate, wayfinder = [], ...controls }: ThreadProps) {
  const actions = { ...controls, wayfinder };
  useEffect(() => {
    const hash = window.location.hash;
    if (hash.startsWith('#task-') || hash.startsWith('#capture-') || hash.startsWith('#plan-')) {
      document.getElementById(hash.slice(1))?.focus();
    }
  }, []);

  const additions = entries.filter(entry => entry.kind !== 'original-capture');
  const newCount = additions.filter(entry => !previousVisit || (entry.createdAt !== null && entry.createdAt > previousVisit)).length;
  const latest = additions.at(-1);
  // The server sorts undated legacy runs ahead of dated entries; head that group once.
  const hasUndated = entries.some(entry => entry.createdAt === null);
  const pending = entries.filter(entry => entry.kind === 'report').filter(report => !report.reviewedAt);
  const countText = newCount === 1 ? '1 new entry' : newCount ? `${newCount} new entries` : 'No new entries';
  const summary = previousVisit ? `${countText} since your last visit.` :
    newCount ? `${newCount} ${newCount === 1 ? 'addition' : 'additions'} to this Topic.` : 'No additions yet.';

  return (
    <>
      <section className="resume-summary" aria-label="Resume summary">
        <h2>Resume summary</h2>
        <p>{summary}</p>
        {latest && <p className="muted">Latest addition · {entryLabel(latest)}{latest.createdAt &&
          <> · {dateFormat.format(new Date(latest.createdAt))}</>}</p>}
        {pending.map(report => (
          <a key={report.id} className="button preview" href={reportPath(report.id, true)}>{report.title}</a>
        ))}
      </section>
      <section aria-label="Thread">
        <h2>Thread</h2>
        <ol className="timeline">
          {hasUndated && <li className="thread-group"><strong>Earlier runs · start time unknown</strong></li>}
          {entries.map(entry => {
            const anchor = entryAnchor(entry);
            return (
              // An approved plan reuses the id of the thinking run that proposed it, so the
              // key combines kind and id to stay unique while anchors keep their existing form.
              <li key={entry.kind + ':' + entry.id} className={entry.kind} id={anchor} tabIndex={anchor ? -1 : undefined}>
                {entry.createdAt && <time dateTime={entry.createdAt}>{dateFormat.format(new Date(entry.createdAt))}</time>}
                <strong>{entryLabel(entry)}</strong>
                <EntryContent entry={entry} />
                {wayfinder.filter(run => run.sourceCaptureId === entry.id).map(run => <WayfinderSession key={run.id} run={run} />)}
                <EntryLinks entry={entry} navigate={navigate} />
                {entry.kind === 'task' && <TaskActions entry={entry} {...actions} />}
                {entry.kind === 'thinking-run' && (
                  <ThinkingRunEntry entry={entry} entries={entries} busy={actions.busy} onDecision={actions.onDecision} />
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}
