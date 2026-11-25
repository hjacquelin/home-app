export interface WorkspaceIntent {
  topicId: string;
  workspaceId: string;
  repository: string;
  projectId: string | null;
  title: string;
}

export interface RunIntent {
  id: string;
  topicId: string;
  taskId: string;
  task: string;
  context: string;
  agentId: string;
  model: string | null;
  workspaceId: string;
  purpose?: 'think' | 'usage-review';
}

export interface LaunchIntent extends Omit<RunIntent, 'model'> {
  hostId: string;
  model: string;
}

export interface SessionAddress {
  hostId: string;
  workspaceId: string;
  agentId: string;
}

export interface TurnEnded {
  status: 'turn-ended';
  agentId: string;
  turnId: string;
  outcome: 'completed' | 'failed' | 'canceled';
  finalMessage: string | null;
}

export type RunObservation = TurnEnded | { status: 'running' | 'awaiting-reply' | 'awaiting-permission' | 'unfinished' };

export interface PaseoAdapter {
  hostId(): Promise<string>;
  defaultModel(): Promise<string>;
  createWorkspace(intent: WorkspaceIntent): Promise<string>;
  observe(intent: LaunchIntent, listener: (observation: RunObservation) => void): Promise<() => void>;
  launch(intent: LaunchIntent): Promise<SessionAddress>;
  close(): Promise<void>;
}
