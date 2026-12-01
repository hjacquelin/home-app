import { useEffect } from 'react';
import { ActionMenu } from './action-menu.tsx';
import { reportPath, runStatuses, SessionLinks } from './ai-reports.tsx';
import type { ThreadEntry } from '../domain/workflow.ts';
import { SpecLink } from './initiative-controls.tsx';
import { PageLink, type Navigate } from './page-link.tsx';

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
};

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function entryAnchor(entry: ThreadEntry): string | undefined {
  switch (entry.kind) {
    case 'task': return 'task-' + entry.id;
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
  onStartInitiative: (captureId: string) => void;
  onThink: (captureId: string) => void;
  wayfinder: WayfinderRun[];
  onWayfinder: (captureId: string) => void;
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

function CaptureActions({ id, busy, onThink, wayfinder, onWayfinder, linkedCaptures, onStartInitiative }:
  Pick<ThreadActions, 'busy' | 'onThink' | 'onWayfinder' | 'onStartInitiative' | 'wayfinder'> & {
    id: string;
    linkedCaptures: Set<string | null>;
  }) {
  return (
    <ActionMenu label="Capture actions" className="capture-actions">
      <button type="button" disabled={busy} onClick={() => onThink(id)}>Think it through with AI</button>
      {!wayfinder.some(run => run.sourceCaptureId === id && run.status !== 'completed' && run.status !== 'no-map') &&
        <button type="button" disabled={busy} onClick={() => onWayfinder(id)}>Explore with Wayfinder</button>}
      <button type="button" disabled={busy || linkedCaptures.has(id)}
        onClick={() => onStartInitiative(id)}>Start an Initiative</button>
    </ActionMenu>
  );
}

function InitiativeLinks({ entry, navigate }: Pick<ThreadProps, 'navigate'> & { entry: EntryOf<'initiative-started' | 'initiative-linked' | 'spec-linked'> }) {
  return (
    <div className="actions">
      {entry.kind === 'initiative-started' && entry.sourceTopicId && entry.sourceCaptureId && (
        <PageLink className="button" href={`/topics/${entry.sourceTopicId}#capture-${entry.sourceCaptureId}`} navigate={navigate}>Source Capture</PageLink>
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

function EntryContent({ entry, actions, linkedCaptures }: {
  entry: ThreadEntry;
  actions: ThreadActions;
  linkedCaptures: Set<string | null>;
}) {
  switch (entry.kind) {
    case 'report':
      return <ReportEntry entry={entry} />;
    case 'initiative-linked':
    case 'wayfinder-map':
      return null;
    case 'original-capture':
    case 'capture':
      return <>
        <p data-testid={entry.kind === 'original-capture' ? 'original-capture' : undefined} className="wording">{entry.text}</p>
        <CaptureActions id={entry.id} {...actions} linkedCaptures={linkedCaptures} />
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
        <SourceCapture id={entry.sourceCaptureId} />
      </div>;
    case 'plan':
    case 'task':
      return entry.sourceCaptureId && <SourceCapture id={entry.sourceCaptureId} />;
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
    if (hash.startsWith('#task-') || hash.startsWith('#capture-')) {
      document.getElementById(hash.slice(1))?.focus();
    }
  }, []);

  const additions = entries.filter(entry => entry.kind !== 'original-capture');
  const newCount = additions.filter(entry => !previousVisit || entry.createdAt > previousVisit).length;
  const latest = additions.at(-1);
  const pending = entries.filter(entry => entry.kind === 'report').filter(report => !report.reviewedAt);
  const linkedCaptures = new Set(entries.flatMap(entry => entry.kind === 'initiative-linked' ? [entry.sourceCaptureId] : []));
  const countText = newCount === 1 ? '1 new entry' : newCount ? `${newCount} new entries` : 'No new entries';
  const summary = previousVisit ? `${countText} since your last visit.` :
    newCount ? `${newCount} ${newCount === 1 ? 'addition' : 'additions'} to this Topic.` : 'No additions yet.';

  return (
    <>
      <section className="resume-summary" aria-label="Resume summary">
        <h2>Resume summary</h2>
        <p>{summary}</p>
        {latest && <p className="muted">Latest addition · {labels[latest.kind]} · {dateFormat.format(new Date(latest.createdAt))}</p>}
        {pending.map(report => (
          <a key={report.id} className="button preview" href={reportPath(report.id, true)}>{report.title}</a>
        ))}
      </section>
      <section aria-label="Thread">
        <h2>Thread</h2>
        <ol className="timeline">
          {entries.map(entry => {
            const anchor = entryAnchor(entry);
            return (
              <li key={entry.id} className={entry.kind} id={anchor} tabIndex={anchor ? -1 : undefined}>
                <time dateTime={entry.createdAt}>{dateFormat.format(new Date(entry.createdAt))}</time>
                <strong>{labels[entry.kind]}</strong>
                <EntryContent entry={entry} actions={actions} linkedCaptures={linkedCaptures} />
                {wayfinder.filter(run => run.sourceCaptureId === entry.id).map(run => <WayfinderSession key={run.id} run={run} />)}
                <EntryLinks entry={entry} navigate={navigate} />
                {entry.kind === 'task' && <TaskActions entry={entry} {...actions} />}
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}
