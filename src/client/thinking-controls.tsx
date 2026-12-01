import { useEffect, useState, type FormEvent } from 'react';
import type { ThinkingSession } from '../domain/thinking.ts';
import type { Topic, TopicPreview } from '../domain/workflow.ts';
import { runStatuses, SessionLinks } from './ai-reports.tsx';
import { getLibrary, runAiTask, startThinking } from './api.ts';

function ContextChoices({ choices, included, disabled, onToggle }: {
  choices: TopicPreview[] | null;
  included: string[];
  disabled: boolean;
  onToggle: (id: string, checked: boolean) => void;
}) {
  if (!choices?.length) return null;
  return (
    <fieldset disabled={disabled}>
      <legend>Include other Topics</legend>
      {choices.map(({ topicId, title, preview }) => (
        <div key={topicId}>
          <label>
            <input type="checkbox" checked={included.includes(topicId)}
              onChange={event => onToggle(topicId, event.target.checked)} />
            {title ? title + ' · ' + preview : preview}
          </label>
        </div>
      ))}
    </fieldset>
  );
}

export function AiContextForm({ topicId, captureId, taskId, onStarted, onCancel }: {
  topicId: string;
  captureId?: string;
  taskId?: string;
  onStarted: (topic: Topic) => void;
  onCancel: () => void;
}) {
  const [choices, setChoices] = useState<TopicPreview[] | null>(null);
  const [included, setIncluded] = useState<string[]>([]);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [loadingFailed, setLoadingFailed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [launchError, setLaunchError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void getLibrary(controller.signal).then(({ captures, initiatives }) => {
      setChoices([...captures, ...initiatives].filter(preview => preview.topicId !== topicId));
    }).catch(() => {
      if (!controller.signal.aborted) setLoadingFailed(true);
    });
    return () => controller.abort();
  }, [topicId]);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (starting) return;
    setStarting(true);
    setLaunchError('');
    try {
      onStarted(await (taskId ? runAiTask(topicId, taskId, included) : startThinking(topicId, captureId!, included, requestId)));
    } catch (error) {
      setLaunchError(error instanceof Error ? error.message : 'Home couldn’t confirm the session. Try again.');
      setStarting(false);
    }
  }

  function toggle(id: string, checked: boolean) {
    setIncluded(checked ? [...included, id] : included.filter(includedId => includedId !== id));
    setRequestId(crypto.randomUUID());
  }

  return (
    <>
      <h1>{taskId ? 'Run task with AI' : 'Think it through with AI'}</h1>
      <p>AI will read this Topic’s Thread and any additional Topics you select.</p>
      <form onSubmit={start}>
        <ContextChoices choices={choices} included={included} disabled={starting} onToggle={toggle} />
        {loadingFailed && <p className="error" role="alert">Home couldn’t load other Topics.</p>}
        {launchError && <p className="error" role="alert">{launchError}</p>}
        <div className="actions">
          <button className="primary" type="submit" disabled={starting}>{starting ? 'Starting…' : taskId ? 'Start AI task' : 'Start thinking with AI'}</button>
          <button type="button" onClick={onCancel} disabled={starting}>Cancel</button>
        </div>
      </form>
    </>
  );
}

function ProposalDecision({ result, busy, onDecision }: {
  result: ThinkingSession['result'];
  busy: boolean;
  onDecision: (decision: 'accept' | 'decline') => void;
}) {
  if (!result || result.kind === 'question') return null;
  const label = result.kind === 'completion' ? 'Accept completion' : result.kind === 'task' ? 'Approve task' : 'Approve plan';
  return (
    <div className="actions">
      <button type="button" disabled={busy} onClick={() => onDecision('accept')}>{label}</button>
      <button type="button" disabled={busy} onClick={() => onDecision('decline')}>Decline</button>
    </div>
  );
}

export function ThinkingResults({ topic, busy, onDecision }: {
  topic: Topic;
  busy: boolean;
  onDecision: (id: string, decision: 'accept' | 'decline') => void;
}) {
  if (!topic.thinking?.length) return null;
  return (
    <section aria-label="AI thinking">
      <h2>AI thinking</h2>
      {topic.thinking.map(({ id, captureId, session, result, status }) => {
        const completion = result?.kind === 'completion';
        const task = completion ? topic.thread.find(entry => entry.kind === 'task' && entry.id === result.taskId) : null;
        return (
          <section key={id} className="resume-summary">
            <a href={'#capture-' + captureId}>Source Capture</a>
            {result && <p className="wording">{result.text}</p>}
            {result?.kind === 'task' && <p className="muted">Proposed owner · {result.owner === 'ai' ? 'AI' : 'You'}</p>}
            {task && <a href={'#task-' + task.id}>{task.text}</a>}
            {status !== 'ready' && <p role="status">{runStatuses[status]}</p>}
            {session && <SessionLinks session={session} />}
            <ProposalDecision result={result} busy={busy} onDecision={decision => onDecision(id, decision)} />
          </section>
        );
      })}
    </section>
  );
}
