import { immediateTransaction } from './sqlite-transaction.ts';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { sessionLinks } from '../domain/ai.ts';
import type { ApprovedPlan, ThinkingResult, ThinkingRun, ThinkingSession } from '../domain/thinking.ts';
import type { Topic } from '../domain/workflow.ts';
import type { AiOptions } from './ai-runs.ts';
import type { AiStore } from './ai-store.ts';
import type { LaunchIntent, RunIntent } from './paseo-adapter.ts';

import { topicContext } from './topic-context.ts';

type SessionRow = Omit<ThinkingSession, 'session' | 'result'> & {
  hostId: string | null;
  agentId: string;
  sessionConfirmed: number;
  result: string | null;
};

type RunRow = Omit<ThinkingRun, 'session' | 'result'> & {
  hostId: string | null;
  agentId: string;
  sessionConfirmed: number;
  result: string | null;
};

type PendingSession = RunIntent & { hostId: string | null; confirmed: number };

interface PriorReport {
  topicId: string;
  topicTitle: string | null;
  owner: 'ai';
  kind: ThinkingResult['kind'];
  text: string;
  proposal: 'approved' | 'declined' | 'pending';
}

function proposalState(decision: string | null): PriorReport['proposal'] {
  if (decision === 'accept') return 'approved';
  if (decision === 'decline') return 'declined';
  return 'pending';
}

function priorReport(topic: Topic, row: { result: string; decision: string | null }): PriorReport {
  const { kind, text } = JSON.parse(row.result) as ThinkingResult;
  return { topicId: topic.id, topicTitle: topic.title, owner: 'ai', kind, text, proposal: proposalState(row.decision) };
}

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
        capture_id TEXT REFERENCES captures(id),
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
        task_id TEXT UNIQUE REFERENCES tasks(id),
        created_at TEXT
      ) STRICT;
      CREATE INDEX IF NOT EXISTS thinking_by_topic ON thinking_sessions(topic_id);
      CREATE TABLE IF NOT EXISTS thinking_turns (
        session_id TEXT NOT NULL REFERENCES thinking_sessions(id),
        turn_id TEXT NOT NULL,
        PRIMARY KEY (session_id, turn_id)
      ) STRICT;
    `);
    const captureColumn = database.prepare("SELECT [notnull] FROM pragma_table_info('thinking_sessions') WHERE name = 'capture_id'").get();
    if (captureColumn?.notnull) immediateTransaction(database, () => {
      database.exec(`
        CREATE TEMP TABLE saved_thinking_turns AS SELECT * FROM thinking_turns;
        DROP TABLE thinking_turns;
        ALTER TABLE thinking_sessions RENAME TO thinking_sessions_old;
        CREATE TABLE thinking_sessions (
          id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES ai_workspaces(topic_id),
          capture_id TEXT REFERENCES captures(id), included_topic_ids TEXT NOT NULL, context TEXT NOT NULL,
          agent_id TEXT NOT NULL UNIQUE, model TEXT, host_id TEXT,
          session_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (session_confirmed IN (0, 1)),
          status TEXT NOT NULL, result TEXT, decision TEXT CHECK (decision IN ('accept', 'decline')),
          decided_at TEXT, task_id TEXT UNIQUE REFERENCES tasks(id),
          created_at TEXT
        ) STRICT;
        INSERT INTO thinking_sessions (
          id, topic_id, capture_id, included_topic_ids, context, agent_id, model, host_id,
          session_confirmed, status, result, decision, decided_at, task_id
        ) SELECT
          id, topic_id, capture_id, included_topic_ids, context, agent_id, model, host_id,
          session_confirmed, status, result, decision, decided_at, task_id
        FROM thinking_sessions_old ORDER BY rowid;
        DROP TABLE thinking_sessions_old;
        CREATE INDEX thinking_by_topic ON thinking_sessions(topic_id);
        CREATE TABLE thinking_turns (session_id TEXT NOT NULL REFERENCES thinking_sessions(id), turn_id TEXT NOT NULL,
          PRIMARY KEY (session_id, turn_id)) STRICT;
        INSERT INTO thinking_turns SELECT * FROM saved_thinking_turns;
        DROP TABLE saved_thinking_turns;
      `);
    });
    const createdColumn = database.prepare("SELECT name FROM pragma_table_info('thinking_sessions') WHERE name = 'created_at'").get();
    immediateTransaction(database, () => {
      if (!createdColumn) database.exec('ALTER TABLE thinking_sessions ADD COLUMN created_at TEXT');
      database.exec("UPDATE thinking_sessions SET created_at = datetime('now') WHERE created_at IS NULL");
    });
  }

  deleteTopicSessions(topicId: string): void {
    this.database.prepare(`
      DELETE FROM thinking_turns WHERE session_id IN (SELECT id FROM thinking_sessions WHERE topic_id = ?)
    `).run(topicId);
    this.database.prepare('DELETE FROM thinking_sessions WHERE topic_id = ?').run(topicId);
  }

  private priorReports(topics: Topic[]): PriorReport[] {
    const reports: PriorReport[] = [];
    for (const topic of topics) {
      const rows = this.database.prepare(`
        SELECT result, decision FROM thinking_sessions
        WHERE topic_id = ? AND status = 'ready' AND result IS NOT NULL
        ORDER BY COALESCE(created_at, ''), rowid
      `).all(topic.id) as { result: string; decision: string | null }[];
      reports.push(...rows.map(row => priorReport(topic, row)));
    }
    return reports;
  }

  begin(topic: Topic, captureId: string | null, includedTopics: Topic[], id: string, config: AiOptions, startedAt: string) {
    const includedIds = JSON.stringify(includedTopics.map(topic => topic.id));
    return immediateTransaction(this.database, () => {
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
        id, topicId: topic.id, taskId: captureId ?? id, task: 'Think it through with AI',
        context: JSON.stringify({
          sourceCaptureId: captureId, currentTopic: topicContext(topic), includedTopics: includedTopics.map(topicContext),
          priorReports: this.priorReports([topic, ...includedTopics]),
        }),
        agentId: randomUUID(), workspaceId: workspace.workspaceId, model: config.model ?? null, purpose: 'think',
      };
      this.database.prepare(`
        INSERT INTO thinking_sessions (id, topic_id, capture_id, included_topic_ids, context, agent_id, model, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'starting', ?)
      `).run(id, topic.id, captureId, includedIds, run.context, run.agentId, run.model, startedAt);
      return { status: 'created' as const, run, workspace };
    });
  }

  pending(): PendingSession[] {
    const rows = this.database.prepare(`
      SELECT s.id, s.topic_id AS topicId, COALESCE(s.capture_id, s.id) AS taskId, s.context, s.agent_id AS agentId,
        s.model, s.host_id AS hostId, s.session_confirmed AS confirmed, w.workspace_id AS workspaceId
      FROM thinking_sessions s JOIN ai_workspaces w ON w.topic_id = s.topic_id
      WHERE s.status <> 'ready' AND (s.status <> 'unfinished' OR s.host_id IS NOT NULL)
    `).all() as unknown as PendingSession[];
    return rows.map(row => ({ ...row, task: 'Think it through with AI', purpose: 'think' }));
  }

  checkedTurns(id: string): string[] {
    return this.database.prepare('SELECT turn_id FROM thinking_turns WHERE session_id = ?')
      .all(id).map(row => String(row.turn_id));
  }

  bindLaunch(run: RunIntent, hostId: string, model: string): LaunchIntent {
    return immediateTransaction(this.database, () => {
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
    return immediateTransaction(this.database, () => {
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
    return immediateTransaction(this.database, () => {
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
        CASE WHEN decision IS NULL THEN result ELSE NULL END AS result, session_confirmed AS sessionConfirmed
      FROM thinking_sessions WHERE topic_id = ? ORDER BY rowid DESC
    `).all(topicId) as unknown as SessionRow[];
    return rows.map(({ hostId, agentId, sessionConfirmed, result, ...session }) => ({
      ...session,
      result: result ? JSON.parse(result) as ThinkingResult : null,
      session: hostId && sessionConfirmed ? sessionLinks(hostId, agentId) : null,
    }));
  }

  runs(topicId: string): ThinkingRun[] {
    const rows = this.database.prepare(`
      SELECT id, COALESCE(created_at, '') AS createdAt, capture_id AS captureId, status, host_id AS hostId, agent_id AS agentId,
        result, decision, task_id AS taskId, session_confirmed AS sessionConfirmed
      FROM thinking_sessions WHERE topic_id = ? ORDER BY createdAt, rowid
    `).all(topicId) as unknown as RunRow[];
    return rows.map(({ hostId, agentId, sessionConfirmed, result, ...run }) => ({
      ...run,
      kind: 'thinking-run' as const,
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
      SELECT task_id AS taskId, capture_id AS captureId FROM thinking_sessions WHERE topic_id = ? AND task_id IS NOT NULL AND capture_id IS NOT NULL
    `).all(topicId) as { taskId: string; captureId: string }[];
    return new Map(rows.map(({ taskId, captureId }) => [taskId, captureId]));
  }
}
