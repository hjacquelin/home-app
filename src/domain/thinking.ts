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
  id: string;
  kind: 'thinking-run';
  createdAt: string;
  captureId: string | null;
  status: ThinkingSession['status'];
  session: AiSession | null;
  result: ThinkingResult | null;
  decision: 'accept' | 'decline' | null;
  taskId: string | null;
}

export interface ApprovedPlan {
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
