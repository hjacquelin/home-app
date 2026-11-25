import { useEffect, useState } from 'react';
import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import type { CapturePreview, Topic } from '../domain/workflow.ts';
import { getLibrary, getTopic, recordTopicRevisit } from './api.ts';
import { CaptureForm } from './capture-form.tsx';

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
      <section className="library">
        <h2>Library</h2>
        <PageLink href="/library" navigate={navigate} className="button preview">Captures</PageLink>
      </section>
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
                onClick={() => { void recordTopicRevisit(capture.topicId).catch(() => {}); }}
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
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (savedTopic) return undefined;

    const controller = new AbortController();
    void getTopic(id, controller.signal)
      .then(setTopic)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [id, savedTopic]);

  return (
    <>
      {savedTopic && <p className="notice" role="status">Capture saved.</p>}
      <h1>{topic?.title ?? 'Capture'}</h1>
      {failed && <p className="error" role="alert">Home couldn’t load this Topic.</p>}
      {!failed && !topic && <p role="status">Loading Topic…</p>}
      {topic && (
        <section aria-label="Thread">
          <ol className="timeline">
            {topic.captures.map((capture, position) => (
              <li key={capture.id}>
                <time dateTime={capture.createdAt}>
                  {new Date(capture.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                </time>
                <strong>{position === 0 ? 'Original Capture' : 'Capture'}</strong>
                <p data-testid={position === 0 ? 'original-capture' : undefined} className="wording">
                  {capture.text}
                </p>
              </li>
            ))}
          </ol>
        </section>
      )}
      <div className="actions">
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
  const capture = location.path === '/capture';
  let screen;
  if (capture) {
    screen = <CaptureForm onSaved={topic => navigate('/topics/' + topic.id, topic)} />;
  } else if (topicId) {
    screen = <TopicScreen key={topicId} id={topicId} savedTopic={location.savedTopic} navigate={navigate} />;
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
