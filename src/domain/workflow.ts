import type { AiReport, TaskRun } from './ai.ts';
import type { ApprovedPlan, ThinkingRun, ThinkingSession } from './thinking.ts';

import type { WayfinderMap, WayfinderRun } from './wayfinder.ts';

export interface Capture {
  id: string;
  text: string;
  createdAt: string;
}

export type TopicNoteKind = 'reflection' | 'takeaway';

export interface ThreadNote extends Capture {
  kind: 'original-capture' | 'capture' | TopicNoteKind;
}

export type TaskOwner = 'user' | 'ai';
export type TaskStatus = 'open' | 'done';

export interface Task extends Capture {
  kind: 'task';
  owner: TaskOwner;
  status: TaskStatus;
  completedAt: string | null;
  run?: TaskRun;
  ticketDraft?: true;
  sourceCaptureId?: string;
}

export interface InitiativeSpec {
  reference: string;
  approvedAt: string | null;
}

export interface Initiative {
  sourceTopicId: string | null;
  sourceCaptureId: string | null;
  summary: string;
  createdAt: string;
  spec: InitiativeSpec | null;
}

export interface InitiativeEvent extends Capture {
  kind: 'initiative-started' | 'initiative-linked' | 'spec-linked';
  initiativeTopicId: string;
  sourceTopicId: string | null;
  sourceCaptureId: string | null;
  specReference: string | null;
}

export type ThreadEntry = ThreadNote | Task | InitiativeEvent | AiReport | ApprovedPlan | ThinkingRun | WayfinderMap;

export interface Topic {
  id: string;
  title: string | null;
  archivedAt: string | null;
  deletionBlocker?: string;
  lastRevisitedAt: string | null;
  captures: Capture[];
  thread: ThreadEntry[];
  initiative: Initiative | null;
  thinking?: ThinkingSession[];
  wayfinder?: WayfinderRun[];
}

export interface TopicPreview {
  topicId: string;
  title: string | null;
  preview: string;
}

export interface CapturePreview extends TopicPreview {
  createdAt: string;
}

export interface Library {
  captures: CapturePreview[];
  initiatives: CapturePreview[];
}
