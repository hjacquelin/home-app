import { useEffect, useRef, useState } from 'react';
import type { Topic, TopicPreview } from '../domain/workflow.ts';
import { ActionMenu } from './action-menu.tsx';
import { ActiveTopicControl } from './active-topic-control.tsx';
import { completeTask, decideThinking, deleteTopic, getArchivedTopics, getLibrary, getPendingWorkspaceCleanup, getTopic, revisitTopic, runTicketDraft, setTopicArchived, startWayfinder } from './api.ts';
import { HomeReviewQueue, ReportScreen } from './ai-reports.tsx';
import { CaptureForm } from './capture-form.tsx';
import { HomeFocus } from './home-focus.tsx';
import { InitiativeForm, InitiativeSpecAction } from './initiative-controls.tsx';
import { PageLink, type Navigate } from './page-link.tsx';
import { ReminderControls } from './reminder-settings.tsx';
import { AiContextForm, ThinkingResults } from './thinking-controls.tsx';
import { TopicEditForm } from './topic-edit-form.tsx';
import type { TopicEdit } from './topic-edit-form.tsx';
import { WayfinderScreen } from './wayfinder.tsx';
import { TopicThread } from './topic-thread.tsx';
import { UsageReviewResultScreen, UsageReviewScreen } from './usage-review.tsx';

interface PageLocation {
  path: string;
  savedTopic?: Topic;
}

function HomeScreen({ navigate }: { navigate: Navigate }) {
  return (
    <>
      <h1>Home</h1>
      <HomeReviewQueue />
      <HomeFocus navigate={navigate} />
      <section className="library" aria-labelledby="library-heading">
        <h2 id="library-heading">Library</h2>
        <div className="library-links">
          <PageLink href="/library" navigate={navigate} className="library-tile">Captures <span aria-hidden="true">›</span></PageLink>
          <PageLink href="/library/initiatives" navigate={navigate} className="library-tile">Initiatives <span aria-hidden="true">›</span></PageLink>
          <PageLink href="/library/archived" navigate={navigate} className="library-tile">Archived <span aria-hidden="true">›</span></PageLink>
        </div>
      </section>
      <div className="actions"><PageLink href="/usage-review" navigate={navigate} className="button">Review usage</PageLink></div>
      <ReminderControls />
    </>
  );
}

function PendingWorkspaceCleanup() {
  const [pending, setPending] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;

    async function refresh() {
      try {
        const status = await getPendingWorkspaceCleanup(controller.signal);
        if (!controller.signal.aborted) setPending(status.pending);
      } catch {
        // Keep the last known status until Home is reachable again.
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 2_000);
      }
    }

    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  return pending > 0
    ? <p role="status">Paseo cleanup pending for {pending} {pending === 1 ? 'workspace' : 'workspaces'}.</p>
    : null;
}

function LibraryScreen({ navigate, section }: { navigate: Navigate; section: 'captures' | 'initiatives' | 'archived' }) {
  const [previews, setPreviews] = useState<TopicPreview[] | null>(null);
  const [failed, setFailed] = useState(false);
  const heading = { captures: 'Captures', initiatives: 'Initiatives', archived: 'Archived' }[section];

  useEffect(() => {
    const controller = new AbortController();
    const previews = section === 'archived' ? getArchivedTopics(controller.signal) :
      getLibrary(controller.signal).then(library => library[section]);
    void previews
      .then(setPreviews)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [section]);

  return (
    <>
      <h1>{heading}</h1>
      {section === 'archived' && <PendingWorkspaceCleanup />}
      {failed && <p className="error" role="alert">Home couldn’t load your {heading}.</p>}
      {!failed && !previews && <p role="status">Loading {heading}…</p>}
      {previews?.length === 0 && <p className="muted">{section === 'archived' ? 'No Archived Topics.' : `No ${heading} yet.`}</p>}
      {previews && previews.length > 0 && (
        <ul className="previews library-results">
          {previews.map(preview => (
            <li key={preview.topicId}>
              <PageLink
                className="button preview"
                href={'/topics/' + preview.topicId}
                navigate={navigate}
              >
                {preview.title && <strong>{preview.title}</strong>}
                <span className="wording muted">{preview.preview}</span>
              </PageLink>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function TopicScreen({
  id,
  savedTopic,
  navigate,
}: {
  id: string;
  savedTopic?: Topic;
  navigate: Navigate;
}) {
  const [topic, setTopic] = useState<Topic | null>(savedTopic ?? null);
  const [previousVisit, setPreviousVisit] = useState(savedTopic?.lastRevisitedAt ?? null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<TopicEdit | 'capture' | 'link-spec' | { captureId: string } | { thinkingCaptureId: string } | { taskId: string } | null>(null);
  const addSheet = useRef<HTMLDialogElement>(null);
  const [notice, setNotice] = useState(savedTopic ? 'Capture saved.' : '');
  const [completingTask, setCompletingTask] = useState<string | null>(null);
  const [completionFailed, setCompletionFailed] = useState(false);
  const [startingTask, setStartingTask] = useState<string | null>(null);
  const [launchFailed, setLaunchFailed] = useState(false);
  const [draftError, setDraftError] = useState('');
  const [approvingSpec, setApprovingSpec] = useState(false);
  const [decidingThinking, setDecidingThinking] = useState(false);
  const [decisionFailed, setDecisionFailed] = useState(false);
  const [startingWayfinder, setStartingWayfinder] = useState(false);
  const [changingArchive, setChangingArchive] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  const archived = Boolean(topic?.archivedAt);
  const busy = changingArchive || startingWayfinder || completingTask !== null || startingTask !== null || approvingSpec || decidingThinking;

  useEffect(() => {
    if (savedTopic) return undefined;

    const controller = new AbortController();
    void revisitTopic(id, controller.signal)
      .then(opened => {
        setPreviousVisit(opened.lastRevisitedAt);
        setTopic(opened);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [id, savedTopic]);

  const hasOpenRun = Boolean(
    topic?.thread.some(entry => entry.kind === 'task' && entry.status === 'open' && entry.run) ||
    topic?.thinking?.some(session => session.status !== 'ready' && session.status !== 'unfinished') ||
    topic?.wayfinder?.some(run => run.status !== 'completed' && run.status !== 'no-map'),
  );
  useEffect(() => {
    if (!hasOpenRun || editing || busy) return undefined;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const updated = await getTopic(id, controller.signal);
        if (!controller.signal.aborted) setTopic(updated);
      } catch {
        // A temporary disconnect leaves the last available Thread in view.
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 2_000);
      }
    }
    timer = setTimeout(refresh, 2_000);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, hasOpenRun, editing, busy]);

  async function changeArchive() {
    setChangingArchive(true);
    setArchiveError('');
    try {
      finish(await setTopicArchived(id, !archived), archived ? 'Topic restored.' : 'Topic archived.');
    } catch (error) {
      setArchiveError(error instanceof Error ? error.message : 'Home couldn’t update this Topic.');
    } finally {
      setChangingArchive(false);
    }
  }

  async function removeTopic() {
    if (!window.confirm('Permanently delete this Topic, its Thread, and its reports? This cannot be undone.')) return;
    setChangingArchive(true);
    setArchiveError('');
    try {
      await deleteTopic(id);
      navigate('/library/archived');
    } catch (error) {
      setArchiveError(error instanceof Error ? error.message : 'Home couldn’t delete this Topic.');
    } finally {
      setChangingArchive(false);
    }
  }

  function finish(updated: Topic, message: string) {
    setTopic(updated);
    setNotice(message);
    setEditing(null);
  }

  async function markTaskDone(taskId: string) {
    if (busy) return;
    setCompletingTask(taskId);
    setCompletionFailed(false);
    setNotice('');
    try {
      finish(await completeTask(id, taskId), 'Task marked done.');
    } catch {
      setCompletionFailed(true);
    } finally {
      setCompletingTask(null);
    }
  }

  async function startDraft() {
    if (busy) return;
    setStartingTask('ticket-drafting');
    setDraftError('');
    setNotice('');
    try {
      setTopic(await runTicketDraft(id));
    } catch (error) {
      setDraftError(error instanceof Error ? error.message : 'Home couldn’t start ticket drafting.');
    } finally {
      setStartingTask(null);
    }
  }

  async function explore(captureId: string) {
    if (busy) return;
    setStartingWayfinder(true);
    setLaunchFailed(false);
    try {
      setTopic(await startWayfinder(id, captureId, crypto.randomUUID()));
    } catch {
      setLaunchFailed(true);
    } finally {
      setStartingWayfinder(false);
    }
  }

  async function decide(id: string, decision: 'accept' | 'decline') {
    if (busy || !topic) return;
    setDecidingThinking(true);
    setDecisionFailed(false);
    setNotice('');
    const result = topic.thinking?.find(session => session.id === id)?.result;
    try {
      const updated = await decideThinking(topic.id, id, decision);
      finish(updated, decision === 'decline' ? 'Suggestion declined.' :
        result?.kind === 'plan' ? 'Plan saved.' : result?.kind === 'completion' ? 'Task marked done.' : 'Task added.');
    } catch {
      setDecisionFailed(true);
    } finally {
      setDecidingThinking(false);
    }
  }

  const cancel = () => setEditing(null);
  if (editing === 'capture') {
    return <CaptureForm topicId={id} onSaved={updated => finish(updated, 'Capture saved.')} onCancel={cancel} />;
  }
  if (editing === 'link-spec') {
    return <InitiativeForm topicId={id} onSaved={updated => finish(updated, 'Spec linked.')} onCancel={cancel} />;
  }
  if (editing && typeof editing === 'object') {
    if ('taskId' in editing) {
      return <AiContextForm topicId={id} taskId={editing.taskId}
        onStarted={updated => finish(updated, '')} onCancel={cancel} />;
    }
    if ('thinkingCaptureId' in editing) {
      return <AiContextForm topicId={id} captureId={editing.thinkingCaptureId}
        onStarted={updated => finish(updated, '')} onCancel={cancel} />;
    }
    return <InitiativeForm topicId={id} captureId={editing.captureId}
      onSaved={initiative => navigate('/topics/' + initiative.id)} onCancel={cancel} />;
  }
  if (editing && topic) {
    return <TopicEditForm topic={topic} edit={editing} onSaved={finish} onCancel={cancel} />;
  }

  function addToTopic(edit: 'reflection' | 'takeaway' | 'capture' | 'task') {
    addSheet.current?.close();
    setEditing(edit);
  }

  return (
    <div className={topic && !archived ? 'topic-with-add' : undefined}>
      {notice && <p className="notice" role="status">{notice}</p>}
      <div className="topic-heading">
        <h1>{topic?.title ?? 'Capture'}</h1>
        {topic && (
          <ActionMenu label="More" className="topic-more">
            <button type="button" disabled={busy || archived} onClick={() => setEditing('rename')}>Rename</button>
            {!archived && <ActiveTopicControl topicId={topic.id} />}
            <button type="button" disabled={busy} onClick={changeArchive}>{archived ? 'Restore' : 'Archive'}</button>
            {archived && <button type="button" disabled={busy || Boolean(topic.deletionBlocker)} onClick={removeTopic}>Delete permanently</button>}
          </ActionMenu>
        )}
      </div>
      {failed && <p className="error" role="alert">Home couldn’t load this Topic.</p>}
      {!failed && !topic && <p role="status">Loading Topic…</p>}
      {archived && <p className="muted">Archived. Restore this Topic to make changes.</p>}
      {archived && topic?.deletionBlocker && <p className="muted">{topic.deletionBlocker}</p>}
      {archiveError && <p className="error" role="alert">{archiveError}</p>}
      {draftError && <p className="error" role="alert">{draftError}</p>}
      {launchFailed && <p className="error" role="alert">Home couldn’t confirm the AI run. Try again.</p>}
      {completionFailed && <p className="error" role="alert">Home couldn’t confirm that the task was marked done. Try again.</p>}
      {decisionFailed && <p className="error" role="alert">Home couldn’t save your decision. Try again.</p>}
      {topic && <ThinkingResults topic={topic} busy={busy || archived} onDecision={decide} />}
      {topic && (
        <TopicThread
          entries={topic.thread}
          wayfinder={topic.wayfinder ?? []}
          onWayfinder={explore}
          previousVisit={previousVisit}
          completingTask={completingTask}
          startingTask={startingTask}
          onRunTask={taskId => setEditing({ taskId })}
          busy={busy || archived}
          navigate={navigate}
          onMarkTaskDone={markTaskDone}
          onStartInitiative={captureId => setEditing({ captureId })}
          onThink={thinkingCaptureId => setEditing({ thinkingCaptureId })}
        />
      )}
      {topic?.thread.some(entry => entry.kind === 'task' && entry.ticketDraft && entry.status === 'open') && (
        <p>Review and approve the ticket proposal in its Paseo session.</p>
      )}
      {topic?.initiative && (
        <div className="actions">
          <InitiativeSpecAction topicId={id} spec={topic.initiative.spec} disabled={busy || archived} approving={approvingSpec} onApproving={setApprovingSpec}
            onDraft={() => startDraft()} draftStarted={topic.thread.some(entry => entry.kind === 'task' && entry.ticketDraft)}
            onLink={() => setEditing('link-spec')} onApproved={updated => finish(updated, 'Spec approved.')} />
        </div>
      )}
      {topic && !archived && (
        <>
          <div className="topic-add">
            <button type="button" className="primary" disabled={busy} aria-haspopup="dialog"
              aria-label="Add to Topic" onClick={() => addSheet.current?.showModal()}>+ Add</button>
          </div>
          <dialog ref={addSheet} className="action-sheet" aria-labelledby="add-to-topic-title">
            <h2 id="add-to-topic-title">Add to Topic</h2>
            <div className="action-list">
              <button type="button" disabled={busy} aria-label="Add a reflection" onClick={() => addToTopic('reflection')}>Reflection</button>
              <button type="button" disabled={busy} aria-label="Save a takeaway" onClick={() => addToTopic('takeaway')}>Takeaway</button>
              <button type="button" disabled={busy} aria-label="Add a related Capture" onClick={() => addToTopic('capture')}>Related Capture</button>
              <button type="button" disabled={busy} aria-label="Add a task" onClick={() => addToTopic('task')}>Task</button>
            </div>
            <button type="button" onClick={() => addSheet.current?.close()}>Cancel</button>
          </dialog>
        </>
      )}
    </div>
  );
}

export function App() {
  const [location, setLocation] = useState<PageLocation>({ path: window.location.pathname });

  useEffect(() => {
    const onPopState = () => setLocation({ path: window.location.pathname });
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function navigate(path: string, savedTopic?: Topic) {
    if (path !== window.location.pathname + window.location.hash) {
      window.history.pushState(null, '', path);
      window.scrollTo(0, 0);
    }

    setLocation({ path: window.location.pathname, savedTopic });
  }

  const topicId = /^\/topics\/([^/]+)$/.exec(location.path)?.[1];
  const report = /^\/reports\/([^/]+)(\/from-topic)?$/.exec(location.path);
  const wayfinder = /^\/wayfinder\/([^/]+)(?:\/(spec)|\/child\/([^/]+))?$/.exec(location.path);
  const usageReview = /^\/usage-review\/([^/]+)$/.exec(location.path);
  const capture = location.path === '/capture';
  let screen;
  if (capture) {
    screen = <CaptureForm onSaved={topic => navigate('/topics/' + topic.id, topic)} />;
  } else if (topicId) {
    screen = <TopicScreen key={topicId} id={topicId} savedTopic={location.savedTopic} navigate={navigate} />;
  } else if (wayfinder) {
    const child = wayfinder[3] ? new URLSearchParams('child=' + wayfinder[3]).get('child') ?? undefined : undefined;
    screen = <WayfinderScreen key={wayfinder[0]} id={wayfinder[1]} child={child} spec={Boolean(wayfinder[2])} />;
  } else if (report) {
    screen = <ReportScreen key={report[0]} id={report[1]} fromTopic={Boolean(report[2])} navigate={navigate} />;
  } else if (usageReview) {
    screen = <UsageReviewResultScreen key={usageReview[1]} id={usageReview[1]} navigate={navigate} />;
  } else if (location.path === '/usage-review') {
    screen = <UsageReviewScreen navigate={navigate} />;
  } else if (location.path === '/library' || location.path === '/library/initiatives' || location.path === '/library/archived') {
    const section = location.path === '/library' ? 'captures' : location.path === '/library/archived' ? 'archived' : 'initiatives';
    screen = <LibraryScreen key={section} navigate={navigate} section={section} />;
  } else {
    screen = <HomeScreen navigate={navigate} />;
  }

  return (
    <>
      <header>
        <PageLink href="/home" navigate={navigate} className="home-link"
          aria-current={location.path === '/home' || location.path === '/' ? 'page' : undefined}>Home</PageLink>
        {!capture && (
          <PageLink href="/capture" navigate={navigate} className="button primary">New Capture</PageLink>
        )}
      </header>
      <main>{screen}</main>
    </>
  );
}
