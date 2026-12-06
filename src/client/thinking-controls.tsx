import { useEffect, useState, type FormEvent } from 'react';
import type { ThinkingSession } from '../domain/thinking.ts';
import type { Topic, TopicPreview } from '../domain/workflow.ts';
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

export function AiContextForm({ topicId, taskId, onStarted, onCancel }: {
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
      onStarted(await (taskId ? runAiTask(topicId, taskId, included) : startThinking(topicId, included, requestId)));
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

export function ProposalDecision({ result, busy, onDecision }: {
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

