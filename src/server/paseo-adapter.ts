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
  purpose?: 'think' | 'usage-review' | 'wayfinder';
  resultPath?: string | null;
  ticketDraft?: { specReference: string; repository: string };
}

export interface LaunchIntent extends Omit<RunIntent, 'model'> {
  hostId: string;
  model: string;
}

export interface WorkspaceAddress {
  hostId: string;
  workspaceId: string;
}

export interface SessionAddress extends WorkspaceAddress {
  agentId: string;
}

export function sameSession(intent: SessionAddress, address: SessionAddress | null): boolean {
  return address?.hostId === intent.hostId && address.agentId === intent.agentId && address.workspaceId === intent.workspaceId;
}

export interface TurnEnded {
  status: 'turn-ended';
  agentId: string;
  turnId: string;
  outcome: 'completed' | 'failed' | 'canceled';
  finalMessage: string | null;
  userMessage?: string;
}

export type RunObservation = TurnEnded
  | { status: 'turn-succeeded'; agentId: string; turnId: string }
  | { status: 'awaiting-reply'; completedBetween?: { startedAt: string; finishedAt: string } }
  | { status: 'running' | 'awaiting-permission' | 'unfinished' };

export interface RunRecovery {
  successfulTurns(): string[];
  checkedTurns?(): string[];
  subscriptionLost(): void;
}

export interface PaseoAdapter {
  /** True only when draft sessions cannot write to disk or use external tracker tools. */
  readonly supportsIsolatedTicketDrafts?: boolean;
  hostId(): Promise<string>;
  defaultModel(): Promise<string>;
  createWorkspace(intent: WorkspaceIntent): Promise<string>;
  observe(intent: LaunchIntent, listener: (observation: RunObservation) => void, recovery?: RunRecovery): Promise<() => void>;
  findSession(intent: LaunchIntent): Promise<SessionAddress | null>;
  launch(intent: LaunchIntent): Promise<SessionAddress>;
  archiveWorkspace(address: WorkspaceAddress): Promise<void>;
  close(): Promise<void>;
}
