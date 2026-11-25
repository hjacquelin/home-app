import { reportPath, runStatuses, SessionLinks } from './ai-reports.tsx';
import type { ThreadEntry } from '../domain/workflow.ts';

const labels: Record<ThreadEntry['kind'], string> = {
  'original-capture': 'Original Capture',
  capture: 'Capture',
  reflection: 'Reflection',
  takeaway: 'Takeaway',
  task: 'Task',
  report: 'AI report',
};

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function TopicThread({ entries, previousVisit, completingTask, startingTask, onRunTask, onMarkTaskDone }: {
  entries: ThreadEntry[];
  previousVisit: string | null;
  completingTask: string | null;
  startingTask: string | null;
  onRunTask: (taskId: string) => void;
  onMarkTaskDone: (taskId: string) => void;
}) {
  const additions = entries.filter(entry => entry.kind !== 'original-capture');
  const newCount = additions.filter(entry => !previousVisit || entry.createdAt > previousVisit).length;
  const latest = additions.at(-1);
  const pending = entries.filter(entry => entry.kind === 'report').filter(report => !report.reviewedAt);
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
            <li key={entry.id} className={entry.kind}>
              <time dateTime={entry.createdAt}>{dateFormat.format(new Date(entry.createdAt))}</time>
              <strong>{labels[entry.kind]}</strong>
              {entry.kind === 'report' ? (
                <>
                  <a className="button preview" href={reportPath(entry.id, true)}>{entry.title}</a>
                  <p className="muted">{entry.reviewedAt ? 'Reviewed' : 'Awaiting review'}</p>
                </>
              ) : (
                <p data-testid={entry.kind === 'original-capture' ? 'original-capture' : undefined} className="wording">
                  {entry.text}
                </p>
              )}
              {entry.kind === 'task' && (
                <>
                  <p className="muted">{entry.owner === 'user' ? 'You' : 'AI'} · {entry.status === 'open' ? 'Open' : 'Done'}</p>
                  {entry.run && entry.run.status !== 'completed' && (
                    <p className="muted">{runStatuses[entry.run.status]}</p>
                  )}
                  {entry.run?.session && <SessionLinks session={entry.run.session} />}
                  {entry.status === 'open' && entry.owner === 'ai' && (!entry.run || entry.run.status === 'unfinished') && (
                    <button type="button" disabled={Boolean(completingTask || startingTask)} onClick={() => onRunTask(entry.id)}>
                      {startingTask === entry.id ? 'Starting…' : 'Run with AI'}
                    </button>
                  )}
                  {entry.status === 'open' && (
                    <button
                      type="button"
                      aria-label={'Mark done for ' + entry.text}
                      onClick={() => onMarkTaskDone(entry.id)}
                      disabled={Boolean(completingTask || startingTask)}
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
