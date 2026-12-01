import type { LaunchIntent, PaseoAdapter, RunObservation, RunRecovery, TurnEnded, WorkspaceAddress, WorkspaceIntent } from './paseo-adapter.ts';

export class FakePaseo implements PaseoAdapter {
  readonly supportsIsolatedTicketDrafts: boolean = true;
  readonly launches: LaunchIntent[] = [];
  readonly workspaces: WorkspaceIntent[] = [];
  private readonly listeners = new Map<string, (result: RunObservation) => void>();
  private readonly latest = new Map<string, RunObservation>();
  private readonly transcript = new Map<string, Map<string, TurnEnded>>();

  async hostId() {
    return 'local pc';
  }

  async defaultModel() {
    return 'test-model';
  }

  async createWorkspace(intent: WorkspaceIntent) {
    this.workspaces.push(intent);
    return intent.workspaceId;
  }

  private replayableTurns(history: Map<string, TurnEnded> | undefined, recovery?: RunRecovery) {
    const replayed = new Set(recovery?.successfulTurns() ?? []);
    if (recovery?.checkedTurns) {
      const checked = new Set(recovery.checkedTurns() ?? []);
      for (const [turnId, turn] of history ?? []) {
        if (turn.outcome === 'completed' && !checked.has(turnId)) replayed.add(turnId);
      }
    }
    return replayed;
  }

  async observe(run: LaunchIntent, listener: (result: RunObservation) => void, recovery?: RunRecovery) {
    this.listeners.set(run.agentId, listener);
    const history = this.transcript.get(run.agentId);
    for (const turnId of this.replayableTurns(history, recovery)) {
      const turn = history?.get(turnId);
      if (turn) {
        if (run.ticketDraft) listener({ status: 'turn-succeeded', agentId: run.agentId, turnId });
        listener(turn);
      }
    }
    const latest = this.latest.get(run.agentId);
    if (latest) listener(latest);
    return () => this.listeners.delete(run.agentId);
  }

  async launch(intent: LaunchIntent) {
    this.launches.push(intent);
    return { hostId: intent.hostId, workspaceId: intent.workspaceId, agentId: intent.agentId };
  }

  async findSession(intent: LaunchIntent) {
    const found = this.launches.find(({ id }) => id === intent.id);
    return found ? { hostId: found.hostId, workspaceId: found.workspaceId, agentId: found.agentId } : null;
  }

  emit(agentId: string, ...results: RunObservation[]) {
    const listener = this.listeners.get(agentId);
    for (const result of results) {
      if (result.status === 'turn-ended' && result.agentId === agentId) {
        const history = this.transcript.get(agentId) ?? new Map();
        history.set(result.turnId, result);
        this.transcript.set(agentId, history);
        this.latest.set(agentId, { status: result.outcome === 'completed' ? 'awaiting-reply' : 'unfinished' });
      } else if (result.status !== 'turn-succeeded' && result.status !== 'turn-ended') {
        this.latest.set(agentId, result);
      }
      listener?.(result);
    }
  }

  readonly archivedWorkspaces: string[] = [];

  async archiveWorkspace({ workspaceId }: WorkspaceAddress) {
    if (!this.archivedWorkspaces.includes(workspaceId)) this.archivedWorkspaces.push(workspaceId);
  }

  async close() {}
}
