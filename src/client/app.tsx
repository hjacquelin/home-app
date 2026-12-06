import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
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
import { WayfinderSession, WayfinderScreen } from './wayfinder.tsx';
import { TopicThread } from './topic-thread.tsx';
import { UsageReviewResultScreen, UsageReviewScreen } from './usage-review.tsx';

interface PageLocation {
  path: string;
  savedTopic?: Topic;
}

type LibrarySection = 'captures' | 'initiatives' | 'archived';
const librarySections = new Map<string, LibrarySection>([
  ['/library', 'captures'],
  ['/library/initiatives', 'initiatives'],
  ['/library/archived', 'archived'],
]);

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

function LibraryScreen({ navigate, section }: { navigate: Navigate; section: LibrarySection }) {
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

function hasActiveTopicRun(topic: Topic | null) {
  if (!topic) return false;
  return Boolean(
    topic.thread.some(entry => entry.kind === 'task' && entry.status === 'open' && entry.run) ||
    topic.thinking?.some(session => session.status !== 'ready' && session.status !== 'unfinished') ||
    topic.wayfinder?.some(run => run.status !== 'completed' && run.status !== 'no-map'),
  );
}

type Addition = 'reflection' | 'takeaway' | 'capture' | 'task';

function AddToTopic({ busy, onAdd, onThink, onStartInitiative, onExplore }: {
  busy: boolean;
  onAdd: (edit: Addition) => void;
  onThink: () => void;
  onStartInitiative: () => void;
  onExplore: () => void;
}) {
  const addSheet = useRef<HTMLDialogElement>(null);

  function addToTopic(action: () => void) {
    addSheet.current?.close();
    action();
  }

  return (
    <>
      <div className="topic-add">
        <button type="button" className="primary" disabled={busy} aria-haspopup="dialog"
          aria-label="Add to Topic" onClick={() => addSheet.current?.showModal()}>+ Add</button>
      </div>
      <dialog ref={addSheet} className="action-sheet" aria-labelledby="add-to-topic-title">
        <h2 id="add-to-topic-title">Add to Topic</h2>
        <div className="action-list">
          <button type="button" disabled={busy} aria-label="Add a reflection" onClick={() => addToTopic(() => onAdd('reflection'))}>Reflection</button>
          <button type="button" disabled={busy} aria-label="Save a takeaway" onClick={() => addToTopic(() => onAdd('takeaway'))}>Takeaway</button>
          <button type="button" disabled={busy} aria-label="Add a related Capture" onClick={() => addToTopic(() => onAdd('capture'))}>Related Capture</button>
          <button type="button" disabled={busy} aria-label="Add a task" onClick={() => addToTopic(() => onAdd('task'))}>Task</button>
          <button type="button" disabled={busy} aria-label="Think it through with AI" onClick={() => addToTopic(onThink)}>Think it through with AI</button>
          <button type="button" disabled={busy} aria-label="Start an Initiative" onClick={() => addToTopic(onStartInitiative)}>Start an Initiative</button>
          <button type="button" disabled={busy} aria-label="Explore with Wayfinder" onClick={() => addToTopic(onExplore)}>Explore with Wayfinder</button>
        </div>
        <button type="button" onClick={() => addSheet.current?.close()}>Cancel</button>
      </dialog>
    </>
  );
}

function TopicMenu({ topic, busy, onRename, onArchive, onDelete }: {
  topic: Topic;
  busy: boolean;
  onRename: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const archived = Boolean(topic.archivedAt);
  return (
    <ActionMenu label="More" className="topic-more">
      <button type="button" disabled={busy || archived} onClick={onRename}>Rename</button>
      {!archived && <ActiveTopicControl topicId={topic.id} />}
      <button type="button" disabled={busy} onClick={onArchive}>{archived ? 'Restore' : 'Archive'}</button>
      {archived && <button type="button" disabled={busy || Boolean(topic.deletionBlocker)} onClick={onDelete}>Delete permanently</button>}
    </ActionMenu>
  );
}

function TopicAvailability({ topic, failed }: { topic: Topic | null; failed: boolean }) {
  if (failed) return <p className="error" role="alert">Home couldn’t load this Topic.</p>;
  if (!topic) return <p role="status">Loading Topic…</p>;
  if (!topic.archivedAt) return null;
  return (
    <>
      <p className="muted">Archived. Restore this Topic to make changes.</p>
      {topic.deletionBlocker && <p className="muted">{topic.deletionBlocker}</p>}
    </>
  );
}

function TopicFrame({ topic, failed, notice, errors, busy, onEdit, onArchive, onDelete, onThink, onStartInitiative, onExplore, children }: {
  topic: Topic | null;
  failed: boolean;
  notice: string;
  errors: string[];
  busy: boolean;
  onEdit: (edit: TopicEditor) => void;
  onArchive: () => void;
  onDelete: () => void;
  onThink: () => void;
  onStartInitiative: () => void;
  onExplore: () => void;
  children?: ReactNode;
}) {
  const canAdd = Boolean(topic && !topic.archivedAt);
  return (
    <div className={canAdd ? 'topic-with-add' : undefined}>
      {notice && <p className="notice" role="status">{notice}</p>}
      <div className="topic-heading">
        <h1>{topic?.title ?? 'Capture'}</h1>
        {topic && <TopicMenu topic={topic} busy={busy} onRename={() => onEdit('rename')}
          onArchive={onArchive} onDelete={onDelete} />}
      </div>
      <TopicAvailability topic={topic} failed={failed} />
      {errors.filter(Boolean).map(message => <p key={message} className="error" role="alert">{message}</p>)}
      {children}
      {canAdd && <AddToTopic busy={busy} onAdd={onEdit} onThink={onThink} onStartInitiative={onStartInitiative} onExplore={onExplore} />}
    </div>
  );
}

function TopicDraftActions({ topic, disabled, approving, onApproving, onDraft, onLink, onApproved }: {
  topic: Topic;
  disabled: boolean;
  approving: boolean;
  onApproving: (approving: boolean) => void;
  onDraft: () => void;
  onLink: () => void;
  onApproved: (topic: Topic) => void;
}) {
  const drafts = topic.thread.filter(entry => entry.kind === 'task' && entry.ticketDraft);
  return (
    <>
      {drafts.some(entry => entry.kind === 'task' && entry.status === 'open') && (
        <p>Review and approve the ticket proposal in its Paseo session.</p>
      )}
      {topic.initiative && (
        <div className="actions">
          <InitiativeSpecAction topicId={topic.id} spec={topic.initiative.spec} disabled={disabled}
            approving={approving} onApproving={onApproving} onDraft={onDraft} draftStarted={drafts.length > 0}
            onLink={onLink} onApproved={onApproved} />
        </div>
      )}
    </>
  );
}

function useTopicArchive(id: string, archived: boolean, navigate: Navigate, finish: (topic: Topic, message: string) => void) {
  const [changingArchive, setChangingArchive] = useState(false);
  const [archiveError, setArchiveError] = useState('');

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

  return { changingArchive, archiveError, changeArchive, removeTopic };
}

type TopicEditor = TopicEdit | 'capture' | 'link-spec' | 'start-initiative' | 'thinking' | { taskId: string };

function EditTopic({ editing, topic, id, finish, cancel, navigate }: {
  editing: TopicEditor;
  topic: Topic | null;
  id: string;
  finish: (topic: Topic, message: string) => void;
  cancel: () => void;
  navigate: Navigate;
}) {
  if (editing === 'capture') {
    return <CaptureForm topicId={id} onSaved={updated => finish(updated, 'Capture saved.')} onCancel={cancel} />;
  }
  if (editing === 'link-spec') {
    return <InitiativeForm topicId={id} onSaved={updated => finish(updated, 'Spec linked.')} onCancel={cancel} />;
  }
  if (editing === 'thinking') {
    return <AiContextForm topicId={id} onStarted={updated => finish(updated, '')} onCancel={cancel} />;
  }
  if (editing === 'start-initiative') {
    return <InitiativeForm topicId={id} starting onSaved={initiative => navigate('/topics/' + initiative.id)} onCancel={cancel} />;
  }
  if (typeof editing === 'object') {
    if ('taskId' in editing) {
      return <AiContextForm topicId={id} taskId={editing.taskId}
        onStarted={updated => finish(updated, '')} onCancel={cancel} />;
    }
  }
  return topic && <TopicEditForm topic={topic} edit={editing} onSaved={finish} onCancel={cancel} />;
}

function useOpenedTopic(id: string, savedTopic?: Topic) {
  const [topic, setTopic] = useState<Topic | null>(savedTopic ?? null);
  const [previousVisit, setPreviousVisit] = useState(savedTopic?.lastRevisitedAt ?? null);
  const [failed, setFailed] = useState(false);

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

  return { topic, setTopic, previousVisit, failed };
}

function useTopicRefresh(id: string, enabled: boolean, setTopic: (topic: Topic) => void) {
  useEffect(() => {
    if (!enabled) return undefined;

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
  }, [id, enabled, setTopic]);
}

function useThreadActions({ id, blocked, setTopic, setNotice, finish }: {
  id: string;
  blocked: boolean;
  setTopic: (topic: Topic) => void;
  setNotice: (notice: string) => void;
  finish: (topic: Topic, notice: string) => void;
}) {
  const [completingTask, setCompletingTask] = useState<string | null>(null);
  const [completionError, setCompletionError] = useState('');
  const [startingTask, setStartingTask] = useState<string | null>(null);
  const [launchError, setLaunchError] = useState('');
  const [draftError, setDraftError] = useState('');
  const [startingWayfinder, setStartingWayfinder] = useState(false);
  const wayfinderRequest = useRef<string | null>(null);
  const busy = blocked || completingTask !== null || startingTask !== null || startingWayfinder;

  async function markTaskDone(taskId: string) {
    if (busy) return;
    setCompletingTask(taskId);
    setCompletionError('');
    setNotice('');
    try {
      finish(await completeTask(id, taskId), 'Task marked done.');
    } catch {
      setCompletionError('Home couldn’t confirm that the task was marked done. Try again.');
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

  async function explore() {
    if (busy) return;
    setStartingWayfinder(true);
    setLaunchError('');
    try {
      wayfinderRequest.current ??= crypto.randomUUID();
      setTopic(await startWayfinder(id, wayfinderRequest.current));
      wayfinderRequest.current = null;
    } catch {
      setLaunchError('Home couldn’t confirm the AI run. Try again.');
    } finally {
      setStartingWayfinder(false);
    }
  }

  return { busy, completingTask, startingTask, completionError, launchError, draftError, markTaskDone, startDraft, explore };
}

function thinkingApprovalNotice(kind: string | undefined) {
  switch (kind) {
    case 'plan': return 'Plan saved.';
    case 'completion': return 'Task marked done.';
    default: return 'Task added.';
  }
}

function TopicWayfinderSessions({ topic }: { topic: Topic }) {
  return <>{topic.wayfinder?.filter(run => !run.sourceCaptureId).map(run => <WayfinderSession key={run.id} run={run} />)}</>;
}

function TopicScreen({ id, savedTopic, navigate }: {
  id: string;
  savedTopic?: Topic;
  navigate: Navigate;
}) {
  const { topic, setTopic, previousVisit, failed } = useOpenedTopic(id, savedTopic);
  const [editing, setEditing] = useState<TopicEditor | null>(null);
  const [notice, setNotice] = useState(savedTopic ? 'Capture saved.' : '');
  const [approvingSpec, setApprovingSpec] = useState(false);
  const [decidingThinking, setDecidingThinking] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const archived = Boolean(topic?.archivedAt);
  const { changingArchive, archiveError, changeArchive, removeTopic } = useTopicArchive(id, archived, navigate, finish);
  const { busy, completingTask, startingTask, completionError, launchError, draftError, markTaskDone, startDraft, explore } =
    useThreadActions({ id, blocked: changingArchive || approvingSpec || decidingThinking, setTopic, setNotice, finish });
  useTopicRefresh(id, hasActiveTopicRun(topic) && !editing && !busy, setTopic);

  function finish(updated: Topic, message: string) {
    setTopic(updated);
    setNotice(message);
    setEditing(null);
  }

  async function decide(id: string, decision: 'accept' | 'decline') {
    if (busy || !topic) return;
    setDecidingThinking(true);
    setDecisionError('');
    setNotice('');
    const result = topic.thinking?.find(session => session.id === id)?.result;
    try {
      const updated = await decideThinking(topic.id, id, decision);
      finish(updated, decision === 'decline' ? 'Suggestion declined.' : thinkingApprovalNotice(result?.kind));
    } catch {
      setDecisionError('Home couldn’t save your decision. Try again.');
    } finally {
      setDecidingThinking(false);
    }
  }

  if (editing) {
    return <EditTopic editing={editing} topic={topic} id={id} finish={finish}
      cancel={() => setEditing(null)} navigate={navigate} />;
  }

  const readOnly = busy || archived;
  return (
    <TopicFrame topic={topic} failed={failed} notice={notice} busy={busy}
      errors={[archiveError, draftError, launchError, completionError, decisionError]}
      onEdit={setEditing} onArchive={changeArchive} onDelete={removeTopic}
      onThink={() => setEditing('thinking')} onStartInitiative={() => setEditing('start-initiative')} onExplore={explore}>
      {topic && <>
        <ThinkingResults topic={topic} busy={readOnly} onDecision={decide} />

        <TopicWayfinderSessions topic={topic} />
        <TopicThread
          entries={topic.thread}
          wayfinder={topic.wayfinder}
          previousVisit={previousVisit}
          completingTask={completingTask}
          startingTask={startingTask}
          onRunTask={taskId => setEditing({ taskId })}
          busy={readOnly}
          navigate={navigate}
          onMarkTaskDone={markTaskDone}
        />
        <TopicDraftActions topic={topic} disabled={readOnly} approving={approvingSpec} onApproving={setApprovingSpec}
          onDraft={startDraft} onLink={() => setEditing('link-spec')} onApproved={updated => finish(updated, 'Spec approved.')} />
      </>}
    </TopicFrame>
  );
}

function AppScreen({ location, navigate }: { location: PageLocation; navigate: Navigate }) {
  const { path, savedTopic } = location;
  if (path === '/capture') {
    return <CaptureForm onSaved={topic => navigate('/topics/' + topic.id, topic)} />;
  }
  if (path === '/usage-review') return <UsageReviewScreen navigate={navigate} />;
  const section = librarySections.get(path);
  if (section) return <LibraryScreen key={section} navigate={navigate} section={section} />;
  return <LinkedScreen path={path} savedTopic={savedTopic} navigate={navigate} />;
}

function LinkedScreen({ path, savedTopic, navigate }: PageLocation & { navigate: Navigate }) {
  const topicId = /^\/topics\/([^/]+)$/.exec(path)?.[1];
  if (topicId) return <TopicScreen key={topicId} id={topicId} savedTopic={savedTopic} navigate={navigate} />;
  const report = /^\/reports\/([^/]+)(\/from-topic)?$/.exec(path);
  if (report) return <ReportScreen key={report[0]} id={report[1]} fromTopic={Boolean(report[2])} navigate={navigate} />;
  const wayfinder = /^\/wayfinder\/([^/]+)(?:\/(spec)|\/child\/([^/]+))?$/.exec(path);
  if (wayfinder) {
    const child = wayfinder[3] ? new URLSearchParams('child=' + wayfinder[3]).get('child') ?? undefined : undefined;
    return <WayfinderScreen key={wayfinder[0]} id={wayfinder[1]} child={child} spec={Boolean(wayfinder[2])} />;
  }
  const usageReview = /^\/usage-review\/([^/]+)$/.exec(path);
  if (usageReview) return <UsageReviewResultScreen key={usageReview[1]} id={usageReview[1]} navigate={navigate} />;
  return <HomeScreen navigate={navigate} />;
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

  return (
    <>
      <header>
        <PageLink href="/home" navigate={navigate} className="home-link"
          aria-current={location.path === '/home' || location.path === '/' ? 'page' : undefined}>Home</PageLink>
        {location.path !== '/capture' && (
          <PageLink href="/capture" navigate={navigate} className="button primary">New Capture</PageLink>
        )}
      </header>
      <main><AppScreen location={location} navigate={navigate} /></main>
    </>
  );
}

