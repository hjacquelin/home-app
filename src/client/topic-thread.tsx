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

export function TopicThread({ entries, previousVisit, completingTask, startingTask, busy, navigate, onRunTask, onMarkTaskDone, onStartInitiative, onThink, wayfinder, onWayfinder }: {
  entries: ThreadEntry[];
  previousVisit: string | null;
  completingTask: string | null;
  busy: boolean;
  startingTask: string | null;
  onRunTask: (taskId: string) => void;
  navigate: Navigate;
  onMarkTaskDone: (taskId: string) => void;
  onStartInitiative: (captureId: string) => void;
  onThink: (captureId: string) => void;
  wayfinder: WayfinderRun[];
  onWayfinder: (captureId: string) => void;
}) {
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
          {entries.map(entry => (
            <li
              key={entry.id}
              className={entry.kind}
              id={entryAnchor(entry)}
              tabIndex={entryAnchor(entry) ? -1 : undefined}
            >
              <time dateTime={entry.createdAt}>{dateFormat.format(new Date(entry.createdAt))}</time>
              <strong>{labels[entry.kind]}</strong>
              {entry.kind === 'report' && (
                <>
                  <a className="button preview" href={reportPath(entry.id, true)}>{entry.title}</a>
                  {entry.tickets?.map(ticket => (
                    <a key={ticket.href} className="button preview" href={ticket.href} target="_blank" rel="noreferrer">{ticket.label}</a>
                  ))}
                  <p className="muted">{entry.reviewedAt ? 'Reviewed' : 'Awaiting review'}</p>
                </>
              )}
              {entry.kind !== 'initiative-linked' && entry.kind !== 'report' && entry.kind !== 'wayfinder-map' && (
                <p data-testid={entry.kind === 'original-capture' ? 'original-capture' : undefined} className="wording">{entry.text}</p>
              )}
              {(entry.kind === 'original-capture' || entry.kind === 'capture') && (
                <ActionMenu label="Capture actions" className="capture-actions">
                  <button type="button" disabled={busy} onClick={() => onThink(entry.id)}>Think it through with AI</button>
                  {!wayfinder.some(run => run.sourceCaptureId === entry.id && run.status !== 'completed' && run.status !== 'no-map') &&
                    <button type="button" disabled={busy} onClick={() => onWayfinder(entry.id)}>Explore with Wayfinder</button>}
                  <button type="button" disabled={busy || linkedCaptures.has(entry.id)}
                    onClick={() => onStartInitiative(entry.id)}>Start an Initiative</button>
                </ActionMenu>
              )}
              {wayfinder.filter(run => run.sourceCaptureId === entry.id).map(run => <WayfinderSession key={run.id} run={run} />)}
              {entry.kind === 'wayfinder-map' && (
                <div className="actions">
                  <a className="button" href={wayfinderPath(entry.id)}>{entry.text}</a>
                  <a href={'#capture-' + entry.sourceCaptureId}>Source Capture</a>
                </div>
              )}
              {(entry.kind === 'plan' || entry.kind === 'task') && entry.sourceCaptureId && (
                <a href={'#capture-' + entry.sourceCaptureId}>Source Capture</a>
              )}
              {(entry.kind === 'initiative-started' || entry.kind === 'initiative-linked' || entry.kind === 'spec-linked') && (
                <div className="actions">
                  {entry.kind === 'initiative-started' && entry.sourceTopicId && entry.sourceCaptureId && (
                    <PageLink className="button" href={`/topics/${entry.sourceTopicId}#capture-${entry.sourceCaptureId}`} navigate={navigate}>Source Capture</PageLink>
                  )}
                  {entry.kind === 'initiative-linked' && (
                    <PageLink className="button" href={'/topics/' + entry.initiativeTopicId} navigate={navigate}>{entry.text}</PageLink>
                  )}
                  {entry.specReference && <SpecLink topicId={entry.initiativeTopicId} reference={entry.specReference} />}
                </div>
              )}
              {entry.kind === 'task' && (
                <>
                  <p className="muted">{entry.owner === 'user' ? 'You' : 'AI'} · {entry.status === 'open' ? 'Open' : 'Done'}</p>
                  {entry.run && entry.run.status !== 'completed' && (
                    <p className="muted">{runStatuses[entry.run.status]}</p>
                  )}
                  {entry.run?.session && <SessionLinks session={entry.run.session} />}
                  {!entry.ticketDraft && entry.status === 'open' && entry.owner === 'ai' && (!entry.run || entry.run.status === 'unfinished') && (
                    <button type="button" disabled={busy} onClick={() => onRunTask(entry.id)}>
                      {startingTask === entry.id ? 'Starting…' : 'Run with AI'}
                    </button>
                  )}
                  {!entry.ticketDraft && entry.status === 'open' && (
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
              )}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
