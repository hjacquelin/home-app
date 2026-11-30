import { useEffect, useState } from 'react';
import type { Focus, FocusTask } from '../domain/focus.ts';
import { getFocus } from './api.ts';
import { PageLink, type Navigate } from './page-link.tsx';

function TaskLink({ topicId, task, navigate, next = false }: {
  topicId: string;
  task: FocusTask;
  navigate: Navigate;
  next?: boolean;
}) {
  return (
    <PageLink className="button preview" href={'/topics/' + topicId + '#task-' + task.id} navigate={navigate}>
      {next && <span className="focus-caption">Next task</span>}
      {task.text}
    </PageLink>
  );
}

export function HomeFocus({ navigate }: { navigate: Navigate }) {
  const [focus, setFocus] = useState<Focus | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void getFocus(controller.signal)
      .then(setFocus)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);

  if (failed) return <p className="error" role="alert">Home couldn’t load your Focus.</p>;
  if (!focus) return <p role="status">Loading Focus…</p>;

  const { activeTopic, unfinishedWork } = focus;
  return (
    <>
      <section className="active-topic" aria-label="Active Topic">
        {activeTopic ? (
          <>
            <p className="focus-cue">Active Topic</p>
            <h2>{activeTopic.title}</h2>
            {activeTopic.nextTask && (
              <TaskLink topicId={activeTopic.id} task={activeTopic.nextTask} navigate={navigate} next />
            )}
            <PageLink className="button" href={'/topics/' + activeTopic.id} navigate={navigate}>Open Topic <span aria-hidden="true">›</span></PageLink>
          </>
        ) : <p className="muted">No Active Topic.</p>}
      </section>
      {unfinishedWork.length > 0 && (
        <details className="unfinished-work">
          <summary>Other unfinished work</summary>
          {unfinishedWork.map(({ topic, tasks }) => (
            <section key={topic.id} aria-labelledby={'unfinished-' + topic.id}>
              <h2 id={'unfinished-' + topic.id}>
                <PageLink href={'/topics/' + topic.id} navigate={navigate}>{topic.title}</PageLink>
              </h2>
              <ul className="previews">
                {tasks.map(task => (
                  <li key={task.id}><TaskLink topicId={topic.id} task={task} navigate={navigate} /></li>
                ))}
              </ul>
            </section>
          ))}
        </details>
      )}
    </>
  );
}
