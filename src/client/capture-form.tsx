import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Topic } from '../domain/workflow.ts';
import { saveCapture } from './api.ts';

export function CaptureForm({ onSaved, topicId, onCancel }: {
  onSaved: (topic: Topic) => void;
  topicId?: string;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const attempt = useRef<{ text: string; id: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() || saving) return;

    if (attempt.current?.text !== draft) attempt.current = { text: draft, id: crypto.randomUUID() };
    setSaving(true);
    setFailed(false);
    let topic: Topic;
    try {
      topic = await saveCapture(draft, attempt.current.id, topicId);
    } catch {
      setFailed(true);
      setSaving(false);
      return;
    }

    onSaved(topic);
  }

  return (
    <>
      <h1>{topicId ? 'Add a related Capture' : 'New Capture'}</h1>
      <form className="capture-form" onSubmit={submit}>
        <label htmlFor="thought">Your thought</label>
        <textarea
          id="thought"
          name="thought"
          placeholder="Type or use your keyboard microphone"
          value={draft}
          onChange={event => setDraft(event.target.value)}
          readOnly={saving}
          required
        />
        {failed && <p className="error" role="alert">Home couldn’t confirm the save. Try again.</p>}
        <div className="actions">
          <button className="primary" type="submit" disabled={saving || !draft.trim()}>
            {saving ? 'Saving…' : 'Save Capture'}
          </button>
          {onCancel && <button type="button" disabled={saving} onClick={onCancel}>Cancel</button>}
        </div>
      </form>
    </>
  );
}
