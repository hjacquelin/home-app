export interface Capture {
  id: string;
  text: string;
  createdAt: string;
}

export interface Topic {
  id: string;
  title: string | null;
  lastRevisitedAt: string | null;
  captures: Capture[];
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
