import { useEffect, useState } from 'react';
import type { ReviewPreview, ReviewProposal, ReviewSelection, UsageActivity, UsageReview } from '../domain/usage-review.ts';
import { runStatuses, SessionLinks } from './ai-reports.tsx';
import { createUsageReviewTasks, getUsageActivity, getUsageReview, previewUsageReview, saveTopicNote, sendUsageReview } from './api.ts';
import { PageLink, type Navigate } from './page-link.tsx';

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function plural(count: number, label: string) {
  return count === 1 ? label : label + 's';
}

function RecentHistory({ activity, navigate, labels }: {
  activity: UsageActivity;
  navigate: Navigate;
  labels: ReadonlyMap<string, string>;
}) {
  const topicLabel = (id: string) => labels.get(id) ?? 'Open Topic';
  const saves = activity.captures.filter(capture => capture.createdAt >= activity.since && capture.createdAt <= activity.until);
  return (
    <>
      <details>
        <summary>{saves.length} {plural(saves.length, 'Capture save')}</summary>
        <ul>{saves.map(capture => (
          <li key={capture.id}>
            <PageLink href={'/topics/' + capture.topicId} navigate={navigate}>{capture.text}</PageLink>
            {' · '}{dateTime.format(new Date(capture.createdAt))}
          </li>
        ))}</ul>
      </details>
      <details>
        <summary>{activity.revisits.length} deliberate Topic {plural(activity.revisits.length, 'revisit')}</summary>
        <ul>{activity.revisits.map(({ topicId, visitedAt }, index) => (
          <li key={index}>
            <PageLink href={'/topics/' + topicId} navigate={navigate}>{topicLabel(topicId)}</PageLink>
            {' · '}{dateTime.format(new Date(visitedAt))}
          </li>
        ))}</ul>
      </details>
      {activity.reflections.length > 0 && (
        <details>
          <summary>Recent Reflections</summary>
          <ul>{activity.reflections.map(({ topicId, text, createdAt }, index) => (
            <li key={index} className="wording">
              {text}{' · '}
              <PageLink href={'/topics/' + topicId} navigate={navigate}>{dateTime.format(new Date(createdAt))}</PageLink>
            </li>
          ))}</ul>
        </details>
      )}
    </>
  );
}

function reflectionDisabled(saving: boolean, topicId: string, text: string) {
  return saving || !topicId || !text.trim();
}

function ReflectionForm({ topicLabels }: { topicLabels: ReadonlyMap<string, string> }) {
  const [recollection, setRecollection] = useState('');
  const [topicId, setTopicId] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());

  async function saveReflection() {
    setSaving(true);
    setNotice('');
    try {
      await saveTopicNote(topicId, 'reflection', recollection, requestId);
      setNotice('Reflection saved.');
      setRequestId(crypto.randomUUID());
      setRecollection('');
    } catch {
      setNotice('Home couldn’t confirm the Reflection. Try again.');
    } finally {
      setSaving(false);
    }
  }

  const formDisabled = reflectionDisabled(saving, topicId, recollection);

  return (
    <>
      <label htmlFor="usage-recollection">What do you remember?</label>
      <p id="usage-recollection-hint">Think about what helped you save, start, or return. If you’re unsure what got in the way, leave the cause open.</p>
      <textarea id="usage-recollection" aria-describedby="usage-recollection-hint" value={recollection} disabled={saving}
        onChange={event => { setRecollection(event.target.value); setRequestId(crypto.randomUUID()); }} />
      {topicLabels.size > 0 && (
        <form onSubmit={event => { event.preventDefault(); void saveReflection(); }}>
          <label htmlFor="usage-reflection-topic">Topic for your Reflection</label>
          <select id="usage-reflection-topic" value={topicId} disabled={saving} onChange={event => {
            setTopicId(event.target.value);
            setRequestId(crypto.randomUUID());
          }}>
            <option value="">Choose a Topic</option>
            {[...topicLabels].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <button type="submit" disabled={formDisabled}>Save as a Reflection</button>
        </form>
      )}
      {notice && <p role="status">{notice}</p>}
    </>
  );
}

function Activity({ activity, navigate }: { activity: UsageActivity; navigate: Navigate }) {
  const topicLabels = new Map<string, string>();
  for (const capture of activity.captures) topicLabels.set(capture.topicId, capture.text);

  return (
    <section aria-labelledby="activity-heading">
      <h2 id="activity-heading">Recent activity</h2>
      <p>Last 7 days</p>
      <RecentHistory activity={activity} navigate={navigate} labels={topicLabels} />
      <ReflectionForm topicLabels={topicLabels} />
    </section>
  );
}

function previewDisabled(busy: boolean, selection: ReviewSelection) {
  return busy || !selection.captureIds.length;
}

function ReviewActivity({ activity, navigate }: { activity: UsageActivity; navigate: Navigate }) {
  return (
    <>
      <Activity activity={activity} navigate={navigate} />
      {activity.latestReviewId && (
        <PageLink href={'/usage-review/' + activity.latestReviewId} navigate={navigate}>Open latest AI review</PageLink>
      )}
      <ReviewForm captures={activity.captures} navigate={navigate} />
    </>
  );
}

function ReviewForm({ captures, navigate }: { captures: UsageActivity['captures']; navigate: Navigate }) {
  const [selection, setSelection] = useState<ReviewSelection>({ captureIds: [], reflections: false, takeaways: false });
  const [preview, setPreview] = useState<(ReviewPreview & { requestId: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function updateSelection(changes: Partial<ReviewSelection>) {
    setSelection({ ...selection, ...changes });
    setPreview(null);
    setError('');
  }

  async function prepare() {
    setBusy(true);
    setError('');
    try {
      setPreview({ ...await previewUsageReview(selection), requestId: crypto.randomUUID() });
    } catch {
      setError('Home couldn’t prepare the preview. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!preview) return;
    setBusy(true);
    setError('');
    try {
      const { id } = await sendUsageReview(selection, preview.revision, preview.requestId);
      navigate('/usage-review/' + id);
    } catch {
      setError('Home couldn’t confirm sending. You can retry sending or preview the material again.');
    } finally {
      setBusy(false);
    }
  }

  if (captures.length === 0) return null;

  return (
    <section aria-labelledby="usage-ai-heading">
      <h2 id="usage-ai-heading">Review Captures with AI</h2>
      <fieldset className="usage-choices" disabled={busy}>
        <legend>Choose Captures</legend>
        {captures.map(capture => (
          <div key={capture.id}>
            <label>
              <input type="checkbox" checked={selection.captureIds.includes(capture.id)} onChange={event => {
                updateSelection({ captureIds: event.target.checked
                  ? [...selection.captureIds, capture.id]
                  : selection.captureIds.filter(id => id !== capture.id) });
              }} />
              <span className="wording">{capture.text}</span>
            </label>
          </div>
        ))}
      </fieldset>
      <fieldset className="usage-choices" disabled={busy}>
        <legend>Optional notes from the selected Captures’ Topics</legend>
        <div><label><input type="checkbox" checked={selection.reflections}
          onChange={event => updateSelection({ reflections: event.target.checked })} /> Include Reflections</label></div>
        <div><label><input type="checkbox" checked={selection.takeaways}
          onChange={event => updateSelection({ takeaways: event.target.checked })} /> Include Takeaways</label></div>
      </fieldset>
      <button type="button" disabled={previewDisabled(busy, selection)} onClick={prepare}>Preview material</button>
      {preview && (
        <section aria-labelledby="material-heading">
          <h3 id="material-heading">Material to send</h3>
          <pre className="wording usage-preview">{preview.context}</pre>
          <button type="button" className="primary" disabled={busy} onClick={send}>Send to AI</button>
        </section>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

export function UsageReviewScreen({ navigate }: { navigate: Navigate }) {
  const [activity, setActivity] = useState<UsageActivity | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void getUsageActivity(controller.signal).then(setActivity).catch(() => {
      if (!controller.signal.aborted) setError('Home couldn’t load your activity.');
    });
    return () => controller.abort();
  }, []);

  return (
    <>
      <h1>Review usage</h1>
      {activity
        ? <ReviewActivity activity={activity} navigate={navigate} />
        : error
          ? <p className="error" role="alert">{error}</p>
          : <p role="status">Loading activity…</p>}
    </>
  );
}

function reviewInProgress(status: UsageReview['status']) {
  return status !== 'ready' && status !== 'unfinished';
}

function useReviewPolling(id: string, setReview: (review: UsageReview) => void, setError: (message: string) => void) {
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;

    function refresh() {
      void getUsageReview(id, controller.signal).then(current => {
        if (controller.signal.aborted) return;
        setReview(current);
        setError('');
        if (reviewInProgress(current.status)) timer = setTimeout(refresh, 1_000);
      }).catch(() => {
        if (controller.signal.aborted) return;
        setError('Home couldn’t load the review. Retrying…');
        timer = setTimeout(refresh, 2_000);
      });
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [id, setReview, setError]);
}

function TaskAvailability({ created, archived }: { created: boolean; archived: boolean }) {
  if (created) return <span role="status">Task created</span>;
  if (archived) return <span className="muted">Restore the Topic to add this task.</span>;
  return null;
}

function FollowUpChoice({ task, review, selected, onChange }: {
  task: ReviewProposal;
  review: UsageReview;
  selected: boolean;
  onChange: (checked: boolean) => void;
}) {
  const created = review.createdTaskIds.includes(task.id);
  const archived = review.archivedTaskIds.includes(task.id);
  return (
    <div>
      <label>
        <input type="checkbox" disabled={created || archived} checked={created || selected}
          onChange={event => onChange(event.target.checked)} />
        {task.text}
      </label>
      <TaskAvailability created={created} archived={archived} />
    </div>
  );
}

function FollowUpTasks({ review, tasks, setReview, setError }: {
  review: UsageReview;
  tasks: ReviewProposal[];
  setReview: (review: UsageReview) => void;
  setError: (message: string) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  async function createTasks() {
    setSaving(true);
    setError('');
    try {
      setReview(await createUsageReviewTasks(review.id, selected));
      setSelected([]);
    } catch {
      setError('Home couldn’t confirm the tasks. Try again.');
    } finally {
      setSaving(false);
    }
  }

  if (tasks.length === 0) return null;
  return (
    <>
      <fieldset className="usage-choices" disabled={saving}>
        <legend>Choose follow-up tasks</legend>
        {tasks.map(task => (
          <FollowUpChoice key={task.id} task={task} review={review} selected={selected.includes(task.id)}
            onChange={checked => setSelected(checked ? [...selected, task.id] : selected.filter(id => id !== task.id))} />
        ))}
      </fieldset>
      <button type="button" className="primary" disabled={saving || !selected.length} onClick={createTasks}>
        Create selected tasks
      </button>
    </>
  );
}

function ReviewStatus({ review, error }: { review: UsageReview | null; error: string }) {
  if (!review) return error ? null : <p role="status">Loading review…</p>;
  if (review.status === 'ready') return null;
  return <p role="status">{runStatuses[review.status]}</p>;
}

function ReviewContent({ review, setReview, setError }: {
  review: UsageReview;
  setReview: (review: UsageReview) => void;
  setError: (message: string) => void;
}) {
  return (
    <>
      {review.session && <SessionLinks session={review.session} />}
      {review.result && (
        <>
          <h2>Recurring themes</h2>
          <p className="wording">{review.result.themes}</p>
          <h2>Possible friction</h2>
          <p className="wording">{review.result.friction}</p>
          <FollowUpTasks review={review} tasks={review.result.tasks} setReview={setReview} setError={setError} />
        </>
      )}
    </>
  );
}

export function UsageReviewResultScreen({ id, navigate }: { id: string; navigate: Navigate }) {
  const [review, setReview] = useState<UsageReview | null>(null);
  const [error, setError] = useState('');

  useReviewPolling(id, setReview, setError);

  return (
    <>
      <h1>AI usage review</h1>
      <ReviewStatus review={review} error={error} />
      {review && <ReviewContent review={review} setReview={setReview} setError={setError} />}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions"><PageLink href="/usage-review" navigate={navigate} className="button">Review usage</PageLink></div>
    </>
  );
}
