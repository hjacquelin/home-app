import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { TaskOwner, Topic, TopicNoteKind } from '../domain/workflow.ts';
import { renameTopic, saveTask, saveTopicNote } from './api.ts';

export type TopicEdit = 'rename' | 'task' | TopicNoteKind;

const fields = {
  rename: { heading: 'Rename Topic', label: 'Topic name', submit: 'Save name', notice: 'Topic renamed.' },
  reflection: { heading: 'Add a reflection', label: 'Your reflection', submit: 'Save reflection', notice: 'Reflection saved.' },
  takeaway: { heading: 'Save a takeaway', label: 'Your takeaway', submit: 'Save takeaway', notice: 'Takeaway saved.' },
  task: { heading: 'Add a task', label: 'Task description', submit: 'Save task', notice: 'Task saved.' },
};

export function TopicEditForm({ topic, edit, onSaved, onCancel }: {
  topic: Topic;
  edit: TopicEdit;
  onSaved: (topic: Topic, message: string) => void;
  onCancel: () => void;
}) {
  const rename = edit === 'rename';
  const [draft, setDraft] = useState(rename ? topic.title ?? '' : '');
  const [owner, setOwner] = useState<TaskOwner>('user');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const attempt = useRef<{ text: string; owner: TaskOwner; id: string } | null>(null);
  const field = fields[edit];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() || saving) return;
    setSaving(true);
    setFailed(false);
    let updated: Topic;
    try {
      if (rename) {
        updated = await renameTopic(topic.id, draft);
      } else {
        if (attempt.current?.text !== draft || attempt.current.owner !== owner) {
          attempt.current = { text: draft, owner, id: crypto.randomUUID() };
        }
        updated = edit === 'task'
          ? await saveTask(topic.id, draft, owner, attempt.current.id)
          : await saveTopicNote(topic.id, edit, draft, attempt.current.id);
      }
    } catch {
      setFailed(true);
      setSaving(false);
      return;
    }
    onSaved(updated, field.notice);
  }

  const Input = rename ? 'input' : 'textarea';

  return (
    <>
      <h1>{field.heading}</h1>
      <form onSubmit={submit}>
        <label htmlFor="topic-edit">{field.label}</label>
        <Input
          id="topic-edit"
          value={draft}
          onChange={event => setDraft(event.target.value)}
          readOnly={saving}
          required
        />
        {edit === 'task' && (
          <>
            <label htmlFor="task-owner">Task owner</label>
            <select
              id="task-owner"
              value={owner}
              onChange={event => setOwner(event.target.value === 'ai' ? 'ai' : 'user')}
              disabled={saving}
            >
              <option value="user">You</option>
              <option value="ai">AI</option>
            </select>
          </>
        )}
        {failed && <p className="error" role="alert">Home couldn’t confirm the save. Try again.</p>}
        <div className="actions">
          <button className="primary" type="submit" disabled={saving || !draft.trim()}>
            {saving ? 'Saving…' : field.submit}
          </button>
          <button type="button" onClick={onCancel} disabled={saving}>Cancel</button>
        </div>
      </form>
    </>
  );
}
