import type { AiStore } from './ai-store.ts';
import type { PaseoAdapter, WorkspaceIntent } from './paseo-adapter.ts';

export function workspaceProvisioner(paseo: PaseoAdapter, ai: AiStore) {
  const creating = new Map<string, Promise<void>>();
  return async (workspace: WorkspaceIntent): Promise<void> => {
    if (ai.workspace(workspace.topicId)?.established) return;
    let pending = creating.get(workspace.topicId);
    if (!pending) {
      pending = paseo.createWorkspace(workspace).then(id => {
        if (id !== workspace.workspaceId) throw new Error('Paseo returned a different workspace.');
        ai.confirmWorkspace(workspace);
      }).finally(() => creating.delete(workspace.topicId));
      creating.set(workspace.topicId, pending);
    }
    await pending;
  };
}
