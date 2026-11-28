import { useEffect, useState } from 'react';
import type { ReviewPreview, ReviewSelection, UsageActivity, UsageReview } from '../domain/usage-review.ts';
import { runStatuses, SessionLinks } from './ai-reports.tsx';
import { createUsageReviewTasks, getUsageActivity, getUsageReview, previewUsageReview, saveTopicNote, sendUsageReview } from './api.ts';
import { PageLink, type Navigate } from './page-link.tsx';

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function Activity({ activity, navigate }: { activity: UsageActivity; navigate: Navigate }) {
  const saves = activity.captures.filter(capture => capture.createdAt >= activity.since && capture.createdAt <= activity.until);
  const [recollection, setRecollection] = useState('');
  const [topicId, setTopicId] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const topicLabels = new Map<string, string>();
  for (const capture of activity.captures) topicLabels.set(capture.topicId, capture.text);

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

  return (
    <section aria-labelledby="activity-heading">
      <h2 id="activity-heading">Recent activity</h2>
      <p>Last 7 days</p>
      <details>
        <summary>{saves.length} {saves.length === 1 ? 'Capture save' : 'Capture saves'}</summary>
        <ul>{saves.map(capture => (
          <li key={capture.id}>
            <PageLink href={'/topics/' + capture.topicId} navigate={navigate}>{capture.text}</PageLink>
            {' · '}{dateTime.format(new Date(capture.createdAt))}
          </li>
        ))}</ul>
      </details>
      <details>
        <summary>{activity.revisits.length} deliberate Topic {activity.revisits.length === 1 ? 'revisit' : 'revisits'}</summary>
        <ul>{activity.revisits.map(({ topicId, visitedAt }, index) => (
          <li key={index}>
            <PageLink href={'/topics/' + topicId} navigate={navigate}>{topicLabels.get(topicId) ?? 'Open Topic'}</PageLink>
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
          <button type="submit" disabled={saving || !topicId || !recollection.trim()}>Save as a Reflection</button>
        </form>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}

export function UsageReviewScreen({ navigate }: { navigate: Navigate }) {
  const [activity, setActivity] = useState<UsageActivity | null>(null);
  const [selection, setSelection] = useState<ReviewSelection>({ captureIds: [], reflections: false, takeaways: false });
  const [preview, setPreview] = useState<(ReviewPreview & { requestId: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void getUsageActivity(controller.signal).then(setActivity).catch(() => {
      if (!controller.signal.aborted) setError('Home couldn’t load your activity.');
    });
    return () => controller.abort();
  }, []);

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

  return (
    <>
      <h1>Review usage</h1>
      {activity && <Activity activity={activity} navigate={navigate} />}
      {activity?.latestReviewId && (
        <PageLink href={'/usage-review/' + activity.latestReviewId} navigate={navigate}>Open latest AI review</PageLink>
      )}
      {activity && activity.captures.length > 0 && (
        <section aria-labelledby="usage-ai-heading">
          <h2 id="usage-ai-heading">Review Captures with AI</h2>
          <fieldset className="usage-choices" disabled={busy}>
            <legend>Choose Captures</legend>
            {activity.captures.map(capture => (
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
          <button type="button" disabled={busy || !selection.captureIds.length} onClick={prepare}>Preview material</button>
          {preview && (
            <section aria-labelledby="material-heading">
              <h3 id="material-heading">Material to send</h3>
              <pre className="wording usage-preview">{preview.context}</pre>
              <button type="button" className="primary" disabled={busy} onClick={send}>Send to AI</button>
            </section>
          )}
        </section>
      )}
      {!activity && !error && <p role="status">Loading activity…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions"><PageLink href="/home" navigate={navigate} className="button">Home</PageLink></div>
    </>
  );
}

export function UsageReviewResultScreen({ id, navigate }: { id: string; navigate: Navigate }) {
  const [review, setReview] = useState<UsageReview | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const current = await getUsageReview(id, controller.signal);
        if (controller.signal.aborted) return;
        setReview(current);
        setError('');
        if (current.status !== 'ready' && current.status !== 'unfinished') timer = setTimeout(refresh, 1_000);
      } catch {
        if (!controller.signal.aborted) {
          setError('Home couldn’t load the review. Retrying…');
          timer = setTimeout(refresh, 2_000);
        }
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [id]);

  async function createTasks() {
    setSaving(true);
    setError('');
    try {
      setReview(await createUsageReviewTasks(id, selected));
      setSelected([]);
    } catch {
      setError('Home couldn’t confirm the tasks. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <h1>AI usage review</h1>
      {!review && !error && <p role="status">Loading review…</p>}
      {review && review.status !== 'ready' && <p role="status">{runStatuses[review.status]}</p>}
      {review?.session && <SessionLinks session={review.session} />}
      {review?.result && (
        <>
          <h2>Recurring themes</h2>
          <p className="wording">{review.result.themes}</p>
          <h2>Possible friction</h2>
          <p className="wording">{review.result.friction}</p>
          {review.result.tasks.length > 0 && (
            <>
              <fieldset className="usage-choices" disabled={saving}>
                <legend>Choose follow-up tasks</legend>
                {review.result.tasks.map(task => {
                  const created = review.createdTaskIds.includes(task.id);
                  const archived = review.archivedTaskIds.includes(task.id);
                  return (
                    <div key={task.id}>
                      <label>
                        <input type="checkbox" disabled={created || archived} checked={created || selected.includes(task.id)} onChange={event => {
                          setSelected(event.target.checked ? [...selected, task.id] : selected.filter(id => id !== task.id));
                        }} />
                        {task.text}
                      </label>
                      {created && <span role="status">Task created</span>}
                      {!created && archived && <span className="muted">Restore the Topic to add this task.</span>}
                    </div>
                  );
                })}
              </fieldset>
              <button type="button" className="primary" disabled={saving || !selected.length} onClick={createTasks}>
                Create selected tasks
              </button>
            </>
          )}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions"><PageLink href="/usage-review" navigate={navigate} className="button">Review usage</PageLink></div>
    </>
  );
}
