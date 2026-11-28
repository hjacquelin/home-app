import type { DatabaseSync } from 'node:sqlite';
import type { WorkspaceAddress } from './paseo-adapter.ts';

export class WorkspaceCleanupStore {
  private readonly database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.database = database;
    database.exec(`
      CREATE TABLE IF NOT EXISTS pending_workspace_archives (
        host_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        PRIMARY KEY (host_id, workspace_id)
      ) STRICT;
    `);
  }

  enqueueExclusiveWorkspaces(topicId: string): void {
    this.database.prepare(`
      WITH workspace_references(topic_id, host_id, workspace_id, owned) AS (
        SELECT topic_id, host_id, workspace_id, established FROM ai_workspaces
        UNION ALL
        SELECT topic_id, host_id, draft_workspace_id, (draft_workspace_established OR dispatched)
          FROM ai_runs WHERE draft_workspace_id IS NOT NULL
        UNION ALL
        SELECT topic_id, host_id, json_extract(intent, '$.workspace.workspaceId'),
          (workspace_established OR confirmed) AND json_extract(intent, '$.workspace.topicId') = 'wayfinder:' || id
          FROM wayfinder_runs
      )
      INSERT OR IGNORE INTO pending_workspace_archives (host_id, workspace_id)
      SELECT candidate.host_id, candidate.workspace_id
      FROM workspace_references candidate
      WHERE candidate.topic_id = ? AND candidate.owned = 1
        AND candidate.host_id IS NOT NULL AND candidate.workspace_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM workspace_references survivor
          WHERE survivor.topic_id <> candidate.topic_id
            AND survivor.workspace_id = candidate.workspace_id
            AND (survivor.host_id = candidate.host_id OR survivor.host_id IS NULL)
        )
    `).run(topicId);
  }

  pending(): WorkspaceAddress[] {
    return this.database.prepare(`
      SELECT host_id AS hostId, workspace_id AS workspaceId FROM pending_workspace_archives ORDER BY rowid
    `).all() as unknown as WorkspaceAddress[];
  }

  complete({ hostId, workspaceId }: WorkspaceAddress): void {
    this.database.prepare('DELETE FROM pending_workspace_archives WHERE host_id = ? AND workspace_id = ?')
      .run(hostId, workspaceId);
  }
}
