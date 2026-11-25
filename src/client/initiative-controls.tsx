import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { InitiativeSpec, Topic } from '../domain/workflow.ts';
import { approveInitiativeSpec, getTicketProposal, linkInitiativeSpec, publishTicketProposal, startInitiative, type TicketProposal } from './api.ts';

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

  async function approve() {
    if (disabled || approving) return;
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
  if (spec.approvedAt && draftStarted) return null;
  if (spec.approvedAt && confirmingDraft) return (
    <div className="actions">
      <button type="button" disabled={disabled} onClick={onDraft}>Run with AI</button>
      <button type="button" disabled={disabled} onClick={() => setConfirmingDraft(false)}>Cancel</button>
    </div>
  );
  if (spec.approvedAt) {
    return <button type="button" disabled={disabled} onClick={() => setConfirmingDraft(true)}>Draft implementation tickets</button>;
  }
  return (
    <>
      <button type="button" disabled={disabled || approving} onClick={approve}>{approving ? 'Approving…' : 'Approve Spec'}</button>
      {failed && <p className="error" role="alert">Home couldn’t confirm approval. Try again.</p>}
    </>
  );
}

export function SpecLink({ topicId, reference }: { topicId: string; reference: string }) {
  const href = /^https?:\/\//i.test(reference) ? reference : `/api/topics/${encodeURIComponent(topicId)}/spec`;
  return <a className="button" href={href} target="_blank" rel="noreferrer">Open Spec</a>;
}

export function TicketProposalReview({ topicId, onPublished }: {
  topicId: string;
  onPublished: (topic: Topic) => void;
}) {
  const [proposal, setProposal] = useState<TicketProposal | null>(null);
  const [latest, setLatest] = useState<TicketProposal | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const updated = await getTicketProposal(topicId, controller.signal);
        if (!controller.signal.aborted && updated) {
          setLatest(updated);
          setProposal(current => current ?? updated);
        }
      } catch {
        if (!controller.signal.aborted) setError('Home couldn’t load the ticket proposal.');
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 3_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [topicId]);

  async function publish(revision: string) {
    setPublishing(true);
    setError('');
    try {
      onPublished(await publishTicketProposal(topicId, revision));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Home couldn’t publish the tickets.');
      setPublishing(false);
    }
  }

  return (
    <section aria-label="Implementation ticket proposal">
      {error && <p className="error" role="alert">{error}</p>}
      {proposal ? (
        <>
          <h2>Review implementation tickets</h2>
          <p>Review the breakdown in Paseo, then approve this exact proposal in Home to publish it.</p>
          {proposal.tickets.map(ticket => (
            <details key={ticket.filename + proposal.revision} open={proposal.tickets.length === 1}>
              <summary>{ticket.filename}</summary>
              <p className="wording">{ticket.markdown}</p>
            </details>
          ))}
          {latest && latest.revision !== proposal.revision && (
            <button type="button" disabled={publishing} onClick={() => { setProposal(latest); setError(''); }}>
              Review updated proposal
            </button>
          )}
          <button type="button" disabled={publishing || latest?.revision !== proposal.revision} onClick={() => void publish(proposal.revision)}>
            {publishing ? 'Publishing…' : 'Approve and publish tickets'}
          </button>
        </>
      ) : <p>Open Paseo to review the draft. When it’s ready, confirm publication here.</p>}
    </section>
  );
}
