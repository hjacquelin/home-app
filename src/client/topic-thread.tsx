import type { ThreadEntry } from '../domain/workflow.ts';

const labels: Record<ThreadEntry['kind'], string> = {
  'original-capture': 'Original Capture',
  capture: 'Capture',
  reflection: 'Reflection',
  takeaway: 'Takeaway',
};

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function TopicThread({ entries, previousVisit }: { entries: ThreadEntry[]; previousVisit: string | null }) {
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
            <li key={entry.id} className={entry.kind}>
              <time dateTime={entry.createdAt}>{dateFormat.format(new Date(entry.createdAt))}</time>
              <strong>{labels[entry.kind]}</strong>
              <p data-testid={entry.kind === 'original-capture' ? 'original-capture' : undefined} className="wording">
                {entry.text}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
