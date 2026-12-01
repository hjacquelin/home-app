import { useEffect, useState } from 'react';
import Markdown from 'react-markdown';
import type { AiReport, AiSession, AiRunStatus } from '../domain/ai.ts';
import { getPendingReports, getReport, reviewReport } from './api.ts';

export const reportPath = (id: string, fromTopic = false) =>
  '/reports/' + encodeURIComponent(id) + (fromTopic ? '/from-topic' : '');

export const runStatuses: Record<AiRunStatus, string> = {
  starting: 'Starting Paseo…',
  running: 'Working in Paseo',
  'awaiting-reply': 'Awaiting a reply in Paseo',
  'awaiting-permission': 'Awaiting permission in Paseo',
  unfinished: 'AI run unfinished',
  'launch-uncertain': 'Paseo launch could not be confirmed',
  completed: 'Report saved',
};

export function SessionLinks({ session }: { session: AiSession }) {
  return (
    <div className="actions">
      <a className="button" href={session.nativeUrl}>Open in Paseo</a>
      <a className="button" href={session.browserUrl}>Open Paseo in browser</a>
    </div>
  );
}

export function HomeReviewQueue() {
  const [pending, setPending] = useState<AiReport[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        setPending(await getPendingReports(controller.signal));
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 3_000);
      }
    }

    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  return (
    <>
      {failed && <p role="alert" className="error">Home couldn’t load reports awaiting review.</p>}
      {pending.length > 0 && (
        <section className="review-queue" aria-labelledby="review-queue-heading">
          <h2 id="review-queue-heading">AI results awaiting review</h2>
          <ul className="previews">
            {pending.map(report => (
              <li key={report.id}>
                <a className="button preview" href={reportPath(report.id)}>{report.title}</a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function ReportContents({ report }: { report: AiReport }) {
  return (
    <>
      <p className="muted">{report.reviewedAt ? 'Reviewed' : 'Awaiting review'}</p>
      <article className="report-body">
        <Markdown skipHtml disallowedElements={['img']}>{report.text}</Markdown>
      </article>
      {report.tickets?.map(ticket => (
        <a key={ticket.href} className="button preview" href={ticket.href} target="_blank" rel="noreferrer">{ticket.label}</a>
      ))}
      <SessionLinks session={report.session} />
    </>
  );
}

export function ReportScreen({ id, fromTopic, navigate }: {
  id: string;
  fromTopic: boolean;
  navigate: (path: string) => void;
}) {
  const [report, setReport] = useState<(AiReport & { topicArchived: boolean }) | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reviewStatus, setReviewStatus] = useState<'idle' | 'saving' | 'failed'>('idle');
  const reviewing = reviewStatus === 'saving';
  const returnToTopic = fromTopic && report;
  const origin = returnToTopic ? '/topics/' + encodeURIComponent(returnToTopic.topicId) : '/home';

  useEffect(() => {
    const controller = new AbortController();
    void getReport(id, controller.signal).then(setReport).catch(() => {
      if (!controller.signal.aborted) setLoadFailed(true);
    });
    return () => controller.abort();
  }, [id]);

  async function markReviewed() {
    if (reviewing) return;
    setReviewStatus('saving');
    try {
      await reviewReport(id);
      navigate(origin);
    } catch {
      setReviewStatus('failed');
    }
  }

  return (
    <>
      <h1>{report?.title ?? 'AI report'}</h1>
      {loadFailed && <p role="alert" className="error">Home couldn’t load this report.</p>}
      {!loadFailed && !report && <p role="status">Loading report…</p>}
      {report && <ReportContents report={report} />}
      {reviewStatus === 'failed' && <p role="alert" className="error">Home couldn’t mark the report reviewed. Try again.</p>}
      <div className="actions">
        {report && !report.reviewedAt && (
          <button className="primary" type="button" disabled={reviewing || report.topicArchived} onClick={markReviewed}>
            {reviewing ? 'Marking reviewed…' : 'Mark as reviewed'}
          </button>
        )}
        <a className="button" href={origin}>{returnToTopic ? 'Back to Topic' : 'Back to Home'}</a>
      </div>
    </>
  );
}
