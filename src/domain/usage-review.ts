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

function validResultHeader(result: Record<string, unknown>, runId: string): result is {
  themes: string;
  friction: string;
  tasks: unknown[];
} {
  const { kind, version, runId: id, themes, friction, tasks } = result;
  return kind === 'usage-review' && version === 1 && id === runId
    && typeof themes === 'string' && !!themes.trim() && typeof friction === 'string' && !!friction.trim()
    && Array.isArray(tasks) && tasks.length <= 10;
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
  const result = parsed as Record<string, unknown>;
  if (!validResultHeader(result, runId)) return null;
  const { themes, friction, tasks } = result;
  const proposals: Omit<ReviewProposal, 'id'>[] = [];
  for (const task of tasks) {
    const { captureId, text } = (task ?? {}) as Record<string, unknown>;
    if (typeof captureId !== 'string' || !captureIds.has(captureId)
        || typeof text !== 'string' || !text.trim() || text.length > 1_000) return null;
    proposals.push({ captureId, text: text.trim() });
  }
  return { themes, friction, tasks: proposals };
}
