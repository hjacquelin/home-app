import { useState } from 'react';
import type { FormEvent } from 'react';
import type { InitiativeSpec, Topic } from '../domain/workflow.ts';
import { approveInitiativeSpec, linkInitiativeSpec, startInitiative } from './api.ts';

export function InitiativeForm({ topicId, captureId, onSaved, onCancel }: {
  topicId: string;
  captureId?: string;
  onSaved: (topic: Topic) => void;
  onCancel: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const starting = captureId !== undefined;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const reference = String(fields.get('spec') ?? '').trim();
    setSaving(true);
    setFailed(false);
    let updated: Topic;
    try {
      updated = starting
        ? await startInitiative(topicId, captureId, String(fields.get('title')), String(fields.get('summary')), reference)
        : await linkInitiativeSpec(topicId, reference);
    } catch {
      setFailed(true);
      setSaving(false);
      return;
    }
    onSaved(updated);
  }

  return (
    <>
      <h1>{starting ? 'Start an Initiative' : 'Link a Spec'}</h1>
      <form onSubmit={submit}>
        <fieldset disabled={saving} className="initiative-fields" aria-label={starting ? 'Initiative details' : 'Spec details'}>
          {starting && (
            <>
              <label htmlFor="initiative-title">Initiative name</label>
              <input id="initiative-title" name="title" required />
              <label htmlFor="initiative-summary">Initiative summary</label>
              <textarea id="initiative-summary" name="summary" required />
            </>
          )}
          <label htmlFor="initiative-spec">Spec reference{starting && ' (optional)'}</label>
          <input id="initiative-spec" name="spec" aria-describedby="spec-reference-help" required={!starting} />
          <p id="spec-reference-help" className="muted">Enter a web URL or a Markdown path relative to the repo.</p>
        </fieldset>
        {failed && <p role="alert" className="error">Home couldn’t confirm the save. Check your entries and try again.</p>}
        <div className="actions">
          <button type="submit" className="primary" disabled={saving}>
            {saving ? 'Saving…' : starting ? 'Start Initiative' : 'Link Spec'}
          </button>
          <button type="button" onClick={onCancel} disabled={saving}>Cancel</button>
        </div>
      </form>
    </>
  );
}

export function InitiativeSpecAction({ topicId, spec, onLink, onApproved, onApproving, approving, disabled, onDraft, draftStarted }: {
  topicId: string;
  spec: InitiativeSpec | null;
  onLink: () => void;
  onApproved: (topic: Topic) => void;
  onApproving: (pending: boolean) => void;
  approving: boolean;
  disabled: boolean;
  onDraft: () => void;
  draftStarted: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [confirmingDraft, setConfirmingDraft] = useState(false);
  const approvalDisabled = disabled || approving;

  async function approve() {
    if (approvalDisabled) return;
    onApproving(true);
    setFailed(false);
    try {
      onApproved(await approveInitiativeSpec(topicId));
    } catch {
      setFailed(true);
    } finally {
      onApproving(false);
    }
  }

  if (!spec) return <button type="button" disabled={disabled} onClick={onLink}>Link a Spec</button>;
  if (!spec.approvedAt) return (
    <>
      <button type="button" disabled={approvalDisabled} onClick={approve}>{approving ? 'Approving…' : 'Approve Spec'}</button>
      {failed && <p className="error" role="alert">Home couldn’t confirm approval. Try again.</p>}
    </>
  );
  if (draftStarted) return null;
  if (!confirmingDraft) {
    return <button type="button" disabled={disabled} onClick={() => setConfirmingDraft(true)}>Draft implementation tickets</button>;
  }
  return (
    <div className="actions">
      <button type="button" disabled={disabled} onClick={onDraft}>Run with AI</button>
      <button type="button" disabled={disabled} onClick={() => setConfirmingDraft(false)}>Cancel</button>
    </div>
  );
}

export function SpecLink({ topicId, reference }: { topicId: string; reference: string }) {
  const href = /^https?:\/\//i.test(reference) ? reference : `/api/topics/${encodeURIComponent(topicId)}/spec`;
  return <a className="button" href={href} target="_blank" rel="noreferrer">Open Spec</a>;
}
