import type { AiSession } from './ai.ts';
import type { TaskOwner } from './workflow.ts';

export type ThinkingResult =
  | { kind: 'question' | 'plan'; text: string }
  | { kind: 'task'; text: string; owner: TaskOwner }
  | { kind: 'completion'; text: string; taskId: string };

export interface ThinkingSession {
  id: string;
  captureId: string | null;
  status: 'starting' | 'running' | 'awaiting-reply' | 'awaiting-permission' | 'unfinished' | 'launch-uncertain' | 'ready';
  session: AiSession | null;
  result: ThinkingResult | null;
}

export interface ThinkingRun {
  /** Start time; null for legacy runs recovered without a recorded start time. */
  createdAt: string | null;
  id: string;
  kind: 'thinking-run';
  captureId: string | null;
  status: ThinkingSession['status'];
  session: AiSession | null;
  result: ThinkingResult | null;
  decision: 'accept' | 'decline' | null;
  taskId: string | null;
}

import type { ThreadEntry } from './workflow.ts';

/** A thinking run is active from its start until it finishes or is abandoned. */
export function hasActiveThinkingRun(entries: ThreadEntry[]): boolean {
  return entries.some(entry => entry.kind === 'thinking-run'
    && entry.status !== 'ready' && entry.status !== 'unfinished');
}

export interface ApprovedPlan {
  /** The id of the approved thinking run: the plan entry reuses it so its Thread anchor (#plan-<runId>) matches the run entry. */
  id: string;
  kind: 'plan';
  text: string;
  createdAt: string;
  sourceCaptureId: string | null;
}

export function thinkingResult(message: string | null, runId: string): ThinkingResult | null {
  if (!message || message.length > 24_000) return null;
  let result: unknown;
  try {
    result = JSON.parse(message);
  } catch {
    return null;
  }
  if (!result || typeof result !== 'object') return null;
  const { version, runId: id, kind, text, owner, taskId } = result as Record<string, unknown>;
  if (version !== 1 || id !== runId || typeof text !== 'string' || !text.trim()) return null;
  if (kind === 'question' || kind === 'plan') return { kind, text };
  if (kind === 'task' && (owner === 'user' || owner === 'ai')) return { kind, text, owner };
  if (kind === 'completion' && typeof taskId === 'string' && taskId) return { kind, text, taskId };
  return null;
}
