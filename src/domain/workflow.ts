export interface Capture {
  id: string;
  text: string;
  createdAt: string;
}

export type TopicNoteKind = 'reflection' | 'takeaway';

export interface ThreadEntry extends Capture {
  kind: 'original-capture' | 'capture' | TopicNoteKind;
}

export interface Topic {
  id: string;
  title: string | null;
  lastRevisitedAt: string | null;
  captures: Capture[];
  thread: ThreadEntry[];
}

export interface CapturePreview {
  topicId: string;
  title: string | null;
  preview: string;
  createdAt: string;
}

export interface Library {
  captures: CapturePreview[];
}
