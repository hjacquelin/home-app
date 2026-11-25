import { useEffect, useState } from 'react';
import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import type { CapturePreview, Topic } from '../domain/workflow.ts';
import { completeTask, getLibrary, getTopic, revisitTopic, runAiTask } from './api.ts';
import { HomeReviewQueue, ReportScreen } from './ai-reports.tsx';
import { CaptureForm } from './capture-form.tsx';
import { ReminderControls } from './reminder-settings.tsx';
import { TopicEditForm } from './topic-edit-form.tsx';
import type { TopicEdit } from './topic-edit-form.tsx';
import { TopicThread } from './topic-thread.tsx';

type Navigate = (path: string, savedTopic?: Topic) => void;

interface PageLocation {
  path: string;
  savedTopic?: Topic;
}

function PageLink({
  href,
  navigate,
  onClick,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; navigate: Navigate }) {
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href);
  }

  return <a {...props} href={href} onClick={follow} />;
}

function HomeScreen({ navigate }: { navigate: Navigate }) {
  return (
    <>
      <h1>Home</h1>
      <HomeReviewQueue />
      <section className="library">
        <h2>Library</h2>
        <PageLink href="/library" navigate={navigate} className="button preview">Captures</PageLink>
      </section>
      <ReminderControls />
    </>
  );
}

function LibraryScreen({ navigate }: { navigate: Navigate }) {
  const [captures, setCaptures] = useState<CapturePreview[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void getLibrary(controller.signal)
      .then(library => setCaptures(library.captures))
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);

  return (
    <>
      <h1>Captures</h1>
      {failed && <p className="error" role="alert">Home couldn’t load your Captures.</p>}
      {!failed && !captures && <p role="status">Loading Captures…</p>}
      {captures?.length === 0 && <p className="muted">No Captures yet.</p>}
      {captures && captures.length > 0 && (
        <ul className="previews">
          {captures.map(capture => (
            <li key={capture.topicId}>
              <PageLink
                className="button preview"
                href={'/topics/' + capture.topicId}
                navigate={navigate}
              >
                {capture.title && <strong>{capture.title}</strong>}
                <span className="wording">{capture.preview}</span>
              </PageLink>
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        <PageLink href="/home" navigate={navigate} className="button">Home</PageLink>
      </div>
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
  const [editing, setEditing] = useState<TopicEdit | 'capture' | null>(null);
  const [notice, setNotice] = useState(savedTopic ? 'Capture saved.' : '');
  const [completingTask, setCompletingTask] = useState<string | null>(null);
  const [completionFailed, setCompletionFailed] = useState(false);
  const [startingTask, setStartingTask] = useState<string | null>(null);
  const [launchFailed, setLaunchFailed] = useState(false);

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

  const hasOpenRun = Boolean(topic?.thread.some(entry => entry.kind === 'task' && entry.status === 'open' && entry.run));
  useEffect(() => {
    if (!hasOpenRun || editing || completingTask || startingTask) return undefined;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        setTopic(await getTopic(id, controller.signal));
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
  }, [id, hasOpenRun, editing, completingTask, startingTask]);

  function finish(updated: Topic, message: string) {
    setTopic(updated);
    setNotice(message);
    setEditing(null);
  }

  async function markTaskDone(taskId: string) {
    if (completingTask || startingTask) return;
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

  async function startTask(taskId: string) {
    if (startingTask || completingTask) return;
    setStartingTask(taskId);
    setLaunchFailed(false);
    setNotice('');
    try {
      setTopic(await runAiTask(id, taskId));
    } catch {
      setLaunchFailed(true);
    } finally {
      setStartingTask(null);
    }
  }

  const cancel = () => setEditing(null);
  if (editing === 'capture') {
    return <CaptureForm topicId={id} onSaved={updated => finish(updated, 'Capture saved.')} onCancel={cancel} />;
  }
  if (editing && topic) {
    return <TopicEditForm topic={topic} edit={editing} onSaved={finish} onCancel={cancel} />;
  }

  return (
    <>
      {notice && <p className="notice" role="status">{notice}</p>}
      <div className="topic-heading">
        <h1>{topic?.title ?? 'Capture'}</h1>
        {topic && <button type="button" disabled={Boolean(completingTask || startingTask)} onClick={() => setEditing('rename')}>Rename</button>}
      </div>
      {failed && <p className="error" role="alert">Home couldn’t load this Topic.</p>}
      {!failed && !topic && <p role="status">Loading Topic…</p>}
      {launchFailed && <p className="error" role="alert">Home couldn’t confirm the AI run. Try again.</p>}
      {completionFailed && <p className="error" role="alert">Home couldn’t confirm that the task was marked done. Try again.</p>}
      {topic && (
        <TopicThread
          entries={topic.thread}
          previousVisit={previousVisit}
          completingTask={completingTask}
          startingTask={startingTask}
          onRunTask={startTask}
          onMarkTaskDone={markTaskDone}
        />
      )}
      <div className="actions">
        {topic && (
          <>
            <button type="button" disabled={Boolean(completingTask || startingTask)} onClick={() => setEditing('reflection')}>Add a reflection</button>
            <button type="button" disabled={Boolean(completingTask || startingTask)} onClick={() => setEditing('takeaway')}>Save a takeaway</button>
            <button type="button" disabled={Boolean(completingTask || startingTask)} onClick={() => setEditing('capture')}>Add a related Capture</button>
            <button type="button" disabled={Boolean(completingTask || startingTask)} onClick={() => setEditing('task')}>Add a task</button>
          </>
        )}
        <PageLink href="/home" navigate={navigate} className="button">Home</PageLink>
        <PageLink href="/capture" navigate={navigate} className="button primary">New Capture</PageLink>
      </div>
    </>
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
    if (path !== location.path) {
      window.history.pushState(null, '', path);
      window.scrollTo(0, 0);
    }

    setLocation({ path, savedTopic });
  }

  const topicId = /^\/topics\/([^/]+)$/.exec(location.path)?.[1];
  const report = /^\/reports\/([^/]+)(\/from-topic)?$/.exec(location.path);
  const capture = location.path === '/capture';
  let screen;
  if (capture) {
    screen = <CaptureForm onSaved={topic => navigate('/topics/' + topic.id, topic)} />;
  } else if (topicId) {
    screen = <TopicScreen key={topicId} id={topicId} savedTopic={location.savedTopic} navigate={navigate} />;
  } else if (report) {
    screen = <ReportScreen key={report[0]} id={report[1]} fromTopic={Boolean(report[2])} navigate={navigate} />;
  } else if (location.path === '/library') {
    screen = <LibraryScreen navigate={navigate} />;
  } else {
    screen = <HomeScreen navigate={navigate} />;
  }

  return (
    <>
      <header>
        <strong>Home</strong>
        {capture && <PageLink href="/home" navigate={navigate} className="button">Home</PageLink>}
        {!capture && !topicId && (
          <PageLink href="/capture" navigate={navigate} className="button">New Capture</PageLink>
        )}
      </header>
      <main>{screen}</main>
    </>
  );
}
