import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { sessionLinks } from '../domain/ai.ts';
import type { ApprovedPlan, ThinkingResult, ThinkingSession } from '../domain/thinking.ts';
import type { Topic } from '../domain/workflow.ts';
import type { AiOptions } from './ai-runs.ts';
import type { AiStore } from './ai-store.ts';
import type { LaunchIntent, RunIntent } from './paseo-adapter.ts';

function topicContext(topic: Topic) {
  return {
    id: topic.id,
    title: topic.title,
    thread: topic.thread.map(entry => entry.kind === 'task'
      ? { id: entry.id, kind: entry.kind, text: entry.text, owner: entry.owner, status: entry.status }
      : { id: entry.id, kind: entry.kind, text: entry.text }),
  };
}

type SessionRow = Omit<ThinkingSession, 'session' | 'result'> & {
  hostId: string | null;
  agentId: string;
  sessionConfirmed: number;
  result: string | null;
};

export class ThinkingStore {
  private readonly database: DatabaseSync;
  private readonly ai: AiStore;

  constructor(database: DatabaseSync, ai: AiStore) {
    this.database = database;
    this.ai = ai;
    database.exec(`
      CREATE TABLE IF NOT EXISTS thinking_sessions (
        id TEXT PRIMARY KEY,
        topic_id TEXT NOT NULL REFERENCES ai_workspaces(topic_id),
        capture_id TEXT NOT NULL REFERENCES captures(id),
        included_topic_ids TEXT NOT NULL,
        context TEXT NOT NULL,
        agent_id TEXT NOT NULL UNIQUE,
        model TEXT,
        host_id TEXT,
        session_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (session_confirmed IN (0, 1)),
        status TEXT NOT NULL,
        result TEXT,
        decision TEXT CHECK (decision IN ('accept', 'decline')),
        decided_at TEXT,
        task_id TEXT UNIQUE REFERENCES tasks(id)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS thinking_by_topic ON thinking_sessions(topic_id);
      CREATE TABLE IF NOT EXISTS thinking_turns (
        session_id TEXT NOT NULL REFERENCES thinking_sessions(id),
        turn_id TEXT NOT NULL,
        PRIMARY KEY (session_id, turn_id)
      ) STRICT;
    `);
  }

  begin(topic: Topic, captureId: string, includedTopics: Topic[], id: string, config: AiOptions) {
    const includedIds = JSON.stringify(includedTopics.map(topic => topic.id));
    return this.transaction(() => {
      const previous = this.database.prepare(`
        SELECT topic_id AS topicId, capture_id AS captureId, included_topic_ids AS includedIds
        FROM thinking_sessions WHERE id = ?
      `).get(id);
      if (previous) {
        return { status: previous.topicId === topic.id && previous.captureId === captureId && previous.includedIds === includedIds
          ? 'existing' as const : 'conflict' as const };
      }

      const workspace = this.ai.reserveWorkspace(topic, config);
      const run: RunIntent = {
        id, topicId: topic.id, taskId: captureId, task: 'Think it through with AI',
        context: JSON.stringify({
          sourceCaptureId: captureId, currentTopic: topicContext(topic), includedTopics: includedTopics.map(topicContext),
        }),
        agentId: randomUUID(), workspaceId: workspace.workspaceId, model: config.model ?? null, purpose: 'think',
      };
      this.database.prepare(`
        INSERT INTO thinking_sessions (id, topic_id, capture_id, included_topic_ids, context, agent_id, model, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'starting')
      `).run(id, topic.id, captureId, includedIds, run.context, run.agentId, run.model);
      return { status: 'created' as const, run, workspace };
    });
  }

  bindLaunch(run: RunIntent, hostId: string, model: string): LaunchIntent {
    return this.transaction(() => {
      this.ai.bindWorkspace(run.topicId, hostId);
      this.database.prepare('UPDATE thinking_sessions SET host_id = ?, model = ? WHERE id = ?').run(hostId, model, run.id);
      return { ...run, hostId, model };
    });
  }

  setStatus(id: string, status: ThinkingSession['status']): void {
    this.database.prepare("UPDATE thinking_sessions SET status = ? WHERE id = ? AND status <> 'ready'").run(status, id);
  }

  confirmSession(id: string): void {
    this.database.prepare(`
      UPDATE thinking_sessions SET session_confirmed = 1, status = CASE WHEN status = 'starting' THEN 'running' ELSE status END
      WHERE id = ?
    `).run(id);
  }

  receive(run: LaunchIntent, turnId: string, result: ThinkingResult): boolean {
    return this.transaction(() => {
      const expected = this.database.prepare(`
        SELECT 1 FROM thinking_sessions WHERE id = ? AND host_id = ? AND agent_id = ? AND status <> 'ready'
      `).get(run.id, run.hostId, run.agentId);
      if (!expected) return false;

      if (result.kind === 'completion' &&
          !this.database.prepare(`
            SELECT 1 FROM tasks WHERE id = ? AND topic_id = ? AND owner = 'user' AND completed_at IS NULL
          `).get(result.taskId, run.topicId)) return false;

      const turn = this.database.prepare(`
        INSERT INTO thinking_turns (session_id, turn_id) VALUES (?, ?) ON CONFLICT DO NOTHING
      `).run(run.id, turnId);
      if (!turn.changes) return false;
      this.database.prepare(`
        UPDATE thinking_sessions SET result = ?, status = ?, session_confirmed = 1
        WHERE id = ?
      `).run(JSON.stringify(result), result.kind === 'question' ? 'awaiting-reply' : 'ready', run.id);
      return result.kind !== 'question';
    });
  }

  decide(topicId: string, id: string, decision: 'accept' | 'decline', now: string) {
    return this.transaction(() => {
      const session = this.database.prepare(`
        SELECT result, decision FROM thinking_sessions WHERE topic_id = ? AND id = ?
      `).get(topicId, id);
      if (!session) return 'missing';
      if (session.decision === decision) return 'saved';
      if (session.decision !== null || typeof session.result !== 'string') return 'conflict';
      const result = JSON.parse(session.result) as ThinkingResult;
      if (result.kind === 'question') return 'conflict';

      let taskId: string | null = null;
      if (decision === 'accept' && result.kind === 'task') {
        taskId = randomUUID();
        this.database.prepare(`
          INSERT INTO tasks (id, topic_id, text, owner, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?)
        `).run(taskId, topicId, result.text, result.owner, randomUUID(), now);
      }
      if (decision === 'accept' && result.kind === 'completion') {
        const completed = this.database.prepare(`
          UPDATE tasks SET completed_at = COALESCE(completed_at, ?) WHERE topic_id = ? AND id = ? AND owner = 'user'
        `).run(now, topicId, result.taskId);
        if (!completed.changes) return 'conflict';
      }

      this.database.prepare('UPDATE thinking_sessions SET decision = ?, decided_at = ?, task_id = ? WHERE id = ?')
        .run(decision, now, taskId, id);
      return 'saved';
    });
  }

  sessions(topicId: string): ThinkingSession[] {
    const rows = this.database.prepare(`
      SELECT id, capture_id AS captureId, status, host_id AS hostId, agent_id AS agentId,
        result, session_confirmed AS sessionConfirmed
      FROM thinking_sessions WHERE topic_id = ? AND decision IS NULL ORDER BY rowid DESC
    `).all(topicId) as unknown as SessionRow[];
    return rows.map(({ hostId, agentId, sessionConfirmed, result, ...session }) => ({
      ...session,
      result: result ? JSON.parse(result) as ThinkingResult : null,
      session: hostId && sessionConfirmed ? sessionLinks(hostId, agentId) : null,
    }));
  }

  plans(topicId: string): ApprovedPlan[] {
    return this.database.prepare(`
      SELECT id, 'plan' AS kind, capture_id AS sourceCaptureId, decided_at AS createdAt, json_extract(result, '$.text') AS text
      FROM thinking_sessions WHERE topic_id = ? AND decision = 'accept' AND json_extract(result, '$.kind') = 'plan'
      ORDER BY rowid
    `).all(topicId) as unknown as ApprovedPlan[];
  }

  taskSources(topicId: string): Map<string, string> {
    const rows = this.database.prepare(`
      SELECT task_id AS taskId, capture_id AS captureId FROM thinking_sessions WHERE topic_id = ? AND task_id IS NOT NULL
    `).all(topicId) as { taskId: string; captureId: string }[];
    return new Map(rows.map(({ taskId, captureId }) => [taskId, captureId]));
  }

  private transaction<T>(write: () => T): T {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const result = write();
      this.database.exec('COMMIT');
      return result;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }
}
