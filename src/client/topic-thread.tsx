import type { ThreadEntry } from '../domain/workflow.ts';
import { SpecLink } from './initiative-controls.tsx';

const labels: Record<ThreadEntry['kind'], string> = {
  'original-capture': 'Original Capture',
  capture: 'Capture',
  reflection: 'Reflection',
  takeaway: 'Takeaway',
  task: 'Task',
  'initiative-started': 'Initiative started',
  'initiative-linked': 'Initiative started',
  'spec-linked': 'Spec linked',
};

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function TopicThread({ entries, previousVisit, completingTask, busy, onMarkTaskDone, onStartInitiative }: {
  entries: ThreadEntry[];
  previousVisit: string | null;
  completingTask: string | null;
  busy: boolean;
  onMarkTaskDone: (taskId: string) => void;
  onStartInitiative: (captureId: string) => void;
}) {
  const additions = entries.filter(entry => entry.kind !== 'original-capture');
  const newCount = additions.filter(entry => !previousVisit || entry.createdAt > previousVisit).length;
  const latest = additions.at(-1);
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
      </section>
      <section aria-label="Thread">
        <h2>Thread</h2>
        <ol className="timeline">
          {entries.map(entry => (
            <li key={entry.id} id={entry.kind === 'original-capture' || entry.kind === 'capture' ? 'capture-' + entry.id : undefined} className={entry.kind}>
              <time dateTime={entry.createdAt}>{dateFormat.format(new Date(entry.createdAt))}</time>
              <strong>{labels[entry.kind]}</strong>
              {entry.kind !== 'initiative-linked' && (
                <p data-testid={entry.kind === 'original-capture' ? 'original-capture' : undefined} className="wording">{entry.text}</p>
              )}
              {(entry.kind === 'original-capture' || entry.kind === 'capture') && (
                <div className="actions">
                  <button type="button" disabled={busy || linkedCaptures.has(entry.id)}
                    onClick={() => onStartInitiative(entry.id)}>Start an Initiative</button>
                </div>
              )}
              {(entry.kind === 'initiative-started' || entry.kind === 'initiative-linked' || entry.kind === 'spec-linked') && (
                <div className="actions">
                  {entry.kind === 'initiative-started' && (
                    <a className="button" href={`/topics/${entry.sourceTopicId}#capture-${entry.sourceCaptureId}`}>Source Capture</a>
                  )}
                  {entry.kind === 'initiative-linked' && (
                    <a className="button" href={'/topics/' + entry.initiativeTopicId}>{entry.text}</a>
                  )}
                  {entry.specReference && <SpecLink topicId={entry.initiativeTopicId} reference={entry.specReference} />}
                </div>
              )}
              {entry.kind === 'task' && (
                <>
                  <p className="muted">{entry.owner === 'user' ? 'You' : 'AI'} · {entry.status === 'open' ? 'Open' : 'Done'}</p>
                  {entry.status === 'open' && (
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
