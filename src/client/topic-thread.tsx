import { useEffect } from 'react';
import type { ThreadEntry } from '../domain/workflow.ts';

const labels: Record<ThreadEntry['kind'], string> = {
  'original-capture': 'Original Capture',
  capture: 'Capture',
  reflection: 'Reflection',
  takeaway: 'Takeaway',
  task: 'Task',
};

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function TopicThread({ entries, previousVisit, completingTask, onMarkTaskDone }: {
  entries: ThreadEntry[];
  previousVisit: string | null;
  completingTask: string | null;
  onMarkTaskDone: (taskId: string) => void;
}) {
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith('#task-')) return;
    const task = document.getElementById(hash.slice(1));
    task?.focus();
  }, []);

  const additions = entries.filter(entry => entry.kind !== 'original-capture');
  const newCount = additions.filter(entry => !previousVisit || entry.createdAt > previousVisit).length;
  const latest = additions.at(-1);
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
            <li
              key={entry.id}
              className={entry.kind}
              id={entry.kind === 'task' ? 'task-' + entry.id : undefined}
              tabIndex={entry.kind === 'task' ? -1 : undefined}
            >
              <time dateTime={entry.createdAt}>{dateFormat.format(new Date(entry.createdAt))}</time>
              <strong>{labels[entry.kind]}</strong>
              <p data-testid={entry.kind === 'original-capture' ? 'original-capture' : undefined} className="wording">
                {entry.text}
              </p>
              {entry.kind === 'task' && (
                <>
                  <p className="muted">{entry.owner === 'user' ? 'You' : 'AI'} · {entry.status === 'open' ? 'Open' : 'Done'}</p>
                  {entry.status === 'open' && (
                    <button
                      type="button"
                      aria-label={'Mark done for ' + entry.text}
                      onClick={() => onMarkTaskDone(entry.id)}
                      disabled={completingTask !== null}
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
