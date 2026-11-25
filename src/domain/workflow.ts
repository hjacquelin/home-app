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
}

export type ThreadEntry = ThreadNote | Task;

export interface Topic {
  id: string;
  title: string | null;
  lastRevisitedAt: string | null;
  captures: Capture[];
  thread: ThreadEntry[];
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
  initiatives?: TopicPreview[];
}
