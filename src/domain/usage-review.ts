import type { AiSession } from './ai.ts';

export interface UsageCapture {
  id: string;
  topicId: string;
  text: string;
  createdAt: string;
}

export interface UsageActivity {
  since: string;
  until: string;
  latestReviewId: string | null;
  captures: UsageCapture[];
  revisits: { topicId: string; visitedAt: string }[];
  reflections: { topicId: string; text: string; createdAt: string }[];
}

export interface ReviewSelection {
  captureIds: string[];
  reflections: boolean;
  takeaways: boolean;
}

export interface ReviewContext {
  captures: { id: string; text: string }[];
  notes?: { captureIds: string[]; reflections?: string[]; takeaways?: string[] }[];
}

export interface ReviewPreview {
  context: string;
  revision: string;
}

export interface ReviewProposal {
  id: string;
  captureId: string;
  text: string;
}

export interface ReviewResult {
  themes: string;
  friction: string;
  tasks: ReviewProposal[];
}

export interface UsageReview {
  id: string;
  status: 'starting' | 'running' | 'awaiting-reply' | 'awaiting-permission' | 'unfinished' | 'ready';
  session: AiSession | null;
  result: ReviewResult | null;
  createdTaskIds: string[];
  archivedTaskIds: string[];
}

export function reviewResult(message: string | null, runId: string, captureIds: ReadonlySet<string>): Omit<ReviewResult, 'tasks'> & {
  tasks: Omit<ReviewProposal, 'id'>[];
} | null {
  if (!message || message.length > 24_000) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(message);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const { kind, version, runId: id, themes, friction, tasks } = parsed as Record<string, unknown>;
  if (kind !== 'usage-review' || version !== 1 || id !== runId
      || typeof themes !== 'string' || !themes.trim() || typeof friction !== 'string' || !friction.trim()
      || !Array.isArray(tasks) || tasks.length > 10) return null;
  const proposals: Omit<ReviewProposal, 'id'>[] = [];
  for (const task of tasks) {
    if (!task || typeof task.captureId !== 'string' || !captureIds.has(task.captureId)
        || typeof task.text !== 'string' || !task.text.trim() || task.text.length > 1_000) return null;
    proposals.push({ captureId: task.captureId, text: task.text.trim() });
  }
  return { themes, friction, tasks: proposals };
}
