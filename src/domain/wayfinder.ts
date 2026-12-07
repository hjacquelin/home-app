import type { AiRunStatus, AiSession } from './ai.ts';

export const childNamePattern = /^[0-9]{2,}-[\p{L}\p{N}_-]+\.md$/u;

export interface WayfinderRun {
  id: string;
  sourceCaptureId: string | null;
  status: AiRunStatus | 'reference-unavailable' | 'no-map';
  session: AiSession | null;
}

export interface WayfinderMap {
  id: string;
  kind: 'wayfinder-map';
  sourceCaptureId: string | null;
  text: string;
  createdAt: string;
}

export interface WayfinderDocument {
  markdown: string;
  source: { url: string; kind: 'capture' | 'topic' };
  hasSpec: boolean;
}
