import type { ReviewPreview, ReviewSelection, UsageActivity, UsageReview } from '../domain/usage-review.ts';
import type { AiReport } from '../domain/ai.ts';
import type { Focus } from '../domain/focus.ts';
import type { ReminderSettings } from '../domain/reminders.ts';
import type { Library, TaskOwner, Topic, TopicNoteKind } from '../domain/workflow.ts';

async function readJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.message === 'string' ? body.message : 'Home request failed (' + response.status + ')');
  }
  return response.json() as Promise<T>;
}

export const getLibrary = (signal: AbortSignal) => readJson<Library>('/api/library', { signal });

export const getTopic = (id: string, signal: AbortSignal) =>
  readJson<Topic>('/api/topics/' + encodeURIComponent(id), { signal });

export const startWayfinder = (topicId: string, captureId: string, requestId: string) =>
  readJson<Topic>(`/api/topics/${encodeURIComponent(topicId)}/captures/${encodeURIComponent(captureId)}/wayfinder`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId }),
  });

export const startThinking = (topicId: string, captureId: string, includedTopicIds: string[], requestId: string) =>
  readJson<Topic>(`/api/topics/${encodeURIComponent(topicId)}/captures/${encodeURIComponent(captureId)}/thinking`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ includedTopicIds, requestId }),
  });

export const decideThinking = (topicId: string, sessionId: string, decision: 'accept' | 'decline') =>
  readJson<Topic>(`/api/topics/${encodeURIComponent(topicId)}/thinking/${encodeURIComponent(sessionId)}/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision }),
  });

export const runAiTask = (topicId: string, taskId: string, includedTopicIds: string[]) =>
  readJson<Topic>('/api/topics/' + encodeURIComponent(topicId) + '/tasks/' + encodeURIComponent(taskId) + '/runs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ includedTopicIds }),
  });

export const getPendingReports = (signal: AbortSignal) =>
  readJson<AiReport[]>('/api/reports/pending', { signal });

export const getReport = (id: string, signal: AbortSignal) =>
  readJson<AiReport>('/api/reports/' + encodeURIComponent(id), { signal });

export async function reviewReport(id: string): Promise<void> {
  const response = await fetch('/api/reports/' + encodeURIComponent(id) + '/review', { method: 'POST' });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.message === 'string' ? body.message : 'Home request failed (' + response.status + ')');
  }
}

export const getFocus = (signal: AbortSignal) => readJson<Focus>('/api/focus', { signal });

export const getActiveTopic = (signal: AbortSignal) =>
  readJson<{ activeTopicId: string | null }>('/api/active-topic', { signal });

export const setTopicActive = (id: string, active: boolean) =>
  readJson<{ activeTopicId: string | null }>('/api/topics/' + encodeURIComponent(id) + '/active', {
    method: active ? 'PUT' : 'DELETE',
  });

export const revisitTopic = (id: string, signal: AbortSignal) =>
  readJson<Topic>('/api/topics/' + encodeURIComponent(id) + '/revisit', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    signal,
  });

export const saveCapture = (text: string, requestId: string, topicId?: string) =>
  readJson<Topic>(topicId ? '/api/topics/' + encodeURIComponent(topicId) + '/captures' : '/api/captures', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, requestId }),
  });

export const renameTopic = (id: string, title: string) =>
  readJson<Topic>('/api/topics/' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });

export const saveTopicNote = (id: string, kind: TopicNoteKind, text: string, requestId: string) =>
  readJson<Topic>('/api/topics/' + encodeURIComponent(id) + '/notes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, text, requestId }),
  });

export const saveTask = (id: string, text: string, owner: TaskOwner, requestId: string) =>
  readJson<Topic>('/api/topics/' + encodeURIComponent(id) + '/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, owner, requestId }),
  });

export const completeTask = (topicId: string, taskId: string) =>
  readJson<Topic>('/api/topics/' + encodeURIComponent(topicId) + '/tasks/' + encodeURIComponent(taskId) + '/complete', {
    method: 'POST',
  });

export const startInitiative = (topicId: string, captureId: string, title: string, summary: string, specReference: string) =>
  readJson<Topic>(`/api/topics/${encodeURIComponent(topicId)}/captures/${encodeURIComponent(captureId)}/initiative`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, summary, specReference }),
  });

export const linkInitiativeSpec = (topicId: string, reference: string) =>
  readJson<Topic>(`/api/topics/${encodeURIComponent(topicId)}/spec`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reference }),
  });

export const approveInitiativeSpec = (topicId: string) =>
  readJson<Topic>(`/api/topics/${encodeURIComponent(topicId)}/spec/approve`, { method: 'POST' });

export const runTicketDraft = (topicId: string) =>
  readJson<Topic>('/api/topics/' + encodeURIComponent(topicId) + '/ticket-drafting/runs', { method: 'POST' });

export const getReminderSettings = (signal: AbortSignal) => readJson<ReminderSettings>('/api/reminders', { signal });

export async function setReminderSubscription(endpoint: string | null): Promise<void> {
  const response = await fetch('/api/reminders', endpoint ? {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint }),
  } : { method: 'DELETE' });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.message === 'string' ? body.message : 'Home request failed (' + response.status + ')');
  }
}

export const getUsageActivity = (signal: AbortSignal) => readJson<UsageActivity>('/api/usage-review', { signal });

function postUsageReview<T>(path: string, body: object) {
  return readJson<T>('/api/usage-review/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export const previewUsageReview = (selection: ReviewSelection) =>
  postUsageReview<ReviewPreview>('preview', selection);

export const sendUsageReview = (selection: ReviewSelection, revision: string, requestId: string) =>
  postUsageReview<{ id: string }>('runs', { ...selection, revision, requestId });

export const getUsageReview = (id: string, signal: AbortSignal) =>
  readJson<UsageReview>('/api/usage-review/runs/' + encodeURIComponent(id), { signal });

export const createUsageReviewTasks = (id: string, taskIds: string[]) =>
  postUsageReview<UsageReview>('runs/' + encodeURIComponent(id) + '/tasks', { taskIds });

export interface TicketProposal {
  revision: string;
  tickets: { filename: string; markdown: string }[];
}

export async function getTicketProposal(topicId: string, signal: AbortSignal): Promise<TicketProposal | null> {
  const response = await fetch('/api/topics/' + encodeURIComponent(topicId) + '/ticket-drafting/proposal', { signal });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Home couldn’t load the ticket proposal.');
  return response.json() as Promise<TicketProposal>;
}

export const publishTicketProposal = (topicId: string, revision: string) =>
  readJson<Topic>('/api/topics/' + encodeURIComponent(topicId) + '/ticket-drafting/proposal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision }),
  });
