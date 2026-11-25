import type { LaunchIntent, PaseoAdapter, RunObservation, WorkspaceIntent } from './paseo-adapter.ts';

export class FakePaseo implements PaseoAdapter {
  readonly launches: LaunchIntent[] = [];
  readonly workspaces: WorkspaceIntent[] = [];
  private readonly listeners = new Map<string, (result: RunObservation) => void>();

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

  async observe(run: LaunchIntent, listener: (result: RunObservation) => void) {
    this.listeners.set(run.agentId, listener);
    return () => this.listeners.delete(run.agentId);
  }

  async launch(intent: LaunchIntent) {
    this.launches.push(intent);
    return { hostId: intent.hostId, workspaceId: intent.workspaceId, agentId: intent.agentId };
  }

  emit(agentId: string, ...results: RunObservation[]) {
    const listener = this.listeners.get(agentId);
    for (const result of results) listener?.(result);
  }

  async close() {}
}
