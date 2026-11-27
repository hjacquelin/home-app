export interface AiSession {
  nativeUrl: string;
  browserUrl: string;
}

export type AiRunStatus = 'starting' | 'running' | 'awaiting-reply' | 'awaiting-permission'
  | 'unfinished' | 'launch-uncertain' | 'completed';

export interface TaskRun {
  id: string;
  status: AiRunStatus;
  session: AiSession | null;
}

export interface AiReport {
  id: string;
  kind: 'report';
  topicId: string;
  title: string;
  text: string;
  createdAt: string;
  reviewedAt: string | null;
  session: AiSession;
  tickets?: { label: string; href: string }[];
}

export interface PaseoBrowserOrigin {
  hostId: string;
  origin: string;
}

export function sessionLinks(hostId: string, agentId: string, browser?: PaseoBrowserOrigin): AiSession {
  const path = '/h/' + encodeURIComponent(hostId) + '/agent/' + encodeURIComponent(agentId);
  const origin = browser?.hostId === hostId ? browser.origin : 'https://app.paseo.sh';
  return { nativeUrl: 'paseo:/' + path, browserUrl: origin + path };
}
