import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { sessionLinks, type AiReport, type AiRunStatus, type TaskRun } from '../domain/ai.ts';
import type { Task, Topic } from '../domain/workflow.ts';
import type { LaunchIntent, RunIntent, WorkspaceIntent } from './paseo-adapter.ts';

interface AiConfiguration {
  repository: string;
  projectId?: string;
  model?: string;
  resultDirectory?: string;
}

type ReportRow = Omit<AiReport, 'kind' | 'session'> & { hostId: string; agentId: string };

const reportProjection = `
  SELECT ai_reports.run_id AS id, ai_runs.topic_id AS topicId, ai_runs.task AS title,
    ai_reports.text, ai_reports.created_at AS createdAt, ai_reports.reviewed_at AS reviewedAt,
    ai_runs.host_id AS hostId, ai_runs.agent_id AS agentId
  FROM ai_reports JOIN ai_runs ON ai_reports.run_id = ai_runs.id
`;

function reportFromRow({ hostId, agentId, ...report }: ReportRow): AiReport {
  return { ...report, kind: 'report', session: sessionLinks(hostId, agentId) };
}

type Workspace = WorkspaceIntent & { hostId: string | null; established: number };
export type RecoverableRun = RunIntent & { hostId: string | null; sessionConfirmed: number; status: AiRunStatus };
type BeginRun = { status: 'ineligible' } | { status: 'existing' | 'created'; run: RecoverableRun };

export class AiStore {
  private readonly database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.database = database;
    database.exec(`
      CREATE TABLE IF NOT EXISTS ai_workspaces (
        topic_id TEXT PRIMARY KEY REFERENCES topics(id),
        workspace_id TEXT NOT NULL UNIQUE,
        repository TEXT NOT NULL,
        project_id TEXT,
        title TEXT NOT NULL,
        host_id TEXT,
        established INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE TABLE IF NOT EXISTS ai_runs (
        id TEXT PRIMARY KEY,
        topic_id TEXT NOT NULL REFERENCES ai_workspaces(topic_id),
        task_id TEXT NOT NULL REFERENCES tasks(id),
        task TEXT NOT NULL,
        context TEXT NOT NULL,
        agent_id TEXT NOT NULL UNIQUE,
        model TEXT,
        status TEXT NOT NULL,
        host_id TEXT,
        session_confirmed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS ai_runs_by_task ON ai_runs(task_id);
      CREATE TABLE IF NOT EXISTS ai_reports (
        run_id TEXT PRIMARY KEY REFERENCES ai_runs(id),
        turn_id TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL,
        reviewed_at TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS ai_successful_turns (
        run_id TEXT NOT NULL REFERENCES ai_runs(id),
        turn_id TEXT NOT NULL,
        checked INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (run_id, turn_id)
      ) STRICT;
    `);
    if (!database.prepare("SELECT 1 FROM pragma_table_info('ai_runs') WHERE name = 'result_path'").get()) {
      this.transaction(() => {
        if (!database.prepare("SELECT 1 FROM pragma_table_info('ai_runs') WHERE name = 'result_path'").get()) {
          database.exec('ALTER TABLE ai_runs ADD COLUMN result_path TEXT');
        }
      });
    }
  }

  begin(topic: Topic, task: Task, config: AiConfiguration, createdAt: string): BeginRun {
    return this.transaction(() => {
      const eligible = this.database.prepare(`
        SELECT 1 FROM tasks WHERE id = ? AND topic_id = ? AND owner = 'ai' AND completed_at IS NULL
      `).get(task.id, topic.id);
      if (!eligible) return { status: 'ineligible' };
      const current = this.recoverableRuns(task.id)[0];
      if (current && current.status !== 'unfinished') return { status: 'existing', run: current };

      const title = topic.title ?? topic.captures[0]?.text.slice(0, 80) ?? 'Home Topic';
      const workspace = this.reserveWorkspace(topic, config);
      const id = randomUUID();
      const run: RunIntent = {
        id, topicId: topic.id, taskId: task.id, task: task.text, agentId: randomUUID(),
        resultPath: config.resultDirectory ? join(config.resultDirectory, id + '.json') : null,
        model: config.model ?? null, workspaceId: workspace.workspaceId,
        context: JSON.stringify({
          id: topic.id, title,
          thread: topic.thread.map(entry => (
            entry.kind === 'task' ? { kind: entry.kind, text: entry.text, owner: entry.owner, status: entry.status }
              : { kind: entry.kind, text: entry.text }
          )),
        }),
      };
      this.database.prepare(`
        INSERT INTO ai_runs (id, topic_id, task_id, task, context, agent_id, model, result_path, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'starting', ?)
      `).run(run.id, run.topicId, run.taskId, run.task, run.context, run.agentId, run.model, run.resultPath ?? null, createdAt);
      return { status: 'created', run: { ...run, hostId: null, sessionConfirmed: 0, status: 'starting' } };
    });
  }

  bindLaunch(run: RunIntent, hostId: string, model: string): LaunchIntent {
    return this.transaction(() => {
      this.bindWorkspace(run.topicId, hostId);
      this.database.prepare('UPDATE ai_runs SET host_id = ?, model = ? WHERE id = ?').run(hostId, model, run.id);
      return { ...run, hostId, model };
    });
  }

  reserveWorkspace(topic: Topic, config: AiConfiguration): Workspace {
    const title = topic.title ?? topic.captures[0]?.text.slice(0, 80) ?? 'Home Topic';
    this.database.prepare(`
      INSERT INTO ai_workspaces (topic_id, workspace_id, repository, project_id, title) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(topic_id) DO NOTHING
    `).run(topic.id, 'wks_' + randomBytes(8).toString('hex'), config.repository, config.projectId ?? null, title);
    return this.workspace(topic.id)!;
  }

  bindWorkspace(topicId: string, hostId: string): void {
    const updated = this.database.prepare(`
      UPDATE ai_workspaces SET host_id = ? WHERE topic_id = ? AND (host_id IS NULL OR host_id = ?)
    `).run(hostId, topicId, hostId);
    if (!updated.changes) throw new Error('The Topic belongs to a different Paseo host.');
  }

  workspace(topicId: string): Workspace | undefined {
    return this.database.prepare(`
      SELECT topic_id AS topicId, workspace_id AS workspaceId, repository, project_id AS projectId,
        title, host_id AS hostId, established FROM ai_workspaces WHERE topic_id = ?
    `).get(topicId) as Workspace | undefined;
  }

  confirmWorkspace(workspace: WorkspaceIntent): void {
    this.database.prepare('UPDATE ai_workspaces SET established = 1 WHERE workspace_id = ?').run(workspace.workspaceId);
  }

  confirmSession(run: LaunchIntent): void {
    this.database.prepare(`
      UPDATE ai_runs SET session_confirmed = 1,
        status = CASE WHEN status IN ('starting', 'launch-uncertain') THEN 'running' ELSE status END
      WHERE id = ? AND host_id = ? AND agent_id = ?
    `).run(run.id, run.hostId, run.agentId);
  }

  markLaunchUncertain(run: LaunchIntent, found: boolean): void {
    this.database.prepare(`
      UPDATE ai_runs SET status = 'launch-uncertain', session_confirmed = MAX(session_confirmed, ?)
      WHERE id = ? AND status <> 'completed'
    `).run(Number(found), run.id);
  }

  recoverableRuns(taskId?: string): RecoverableRun[] {
    return this.database.prepare(`
      SELECT r.id, r.topic_id AS topicId, r.task_id AS taskId, r.task, r.context, r.agent_id AS agentId,
        r.model, r.result_path AS resultPath, r.host_id AS hostId, r.session_confirmed AS sessionConfirmed,
        r.status, w.workspace_id AS workspaceId
      FROM ai_runs r JOIN ai_workspaces w ON w.topic_id = r.topic_id JOIN tasks t ON t.id = r.task_id
      WHERE t.owner = 'ai' AND t.completed_at IS NULL AND r.status <> 'completed'
        AND r.rowid = (SELECT MAX(rowid) FROM ai_runs WHERE task_id = r.task_id)
        AND (? IS NULL OR r.task_id = ?)
    `).all(taskId ?? null, taskId ?? null) as unknown as RecoverableRun[];
  }

  setStatus(runId: string, status: AiRunStatus): void {
    this.database.prepare("UPDATE ai_runs SET status = ? WHERE id = ? AND status <> 'completed'").run(status, runId);
  }

  recordSuccessfulTurn(runId: string, turnId: string): void {
    this.database.prepare('INSERT OR IGNORE INTO ai_successful_turns (run_id, turn_id) VALUES (?, ?)').run(runId, turnId);
  }

  uncheckedSuccessfulTurns(runId: string): string[] {
    const rows = this.database.prepare(`
      SELECT turn_id AS turnId FROM ai_successful_turns WHERE run_id = ? AND checked = 0 ORDER BY rowid DESC
    `).all(runId) as { turnId: string }[];
    return rows.map(({ turnId }) => turnId);
  }

  checkSuccessfulTurn(runId: string, turnId: string): void {
    this.database.prepare('UPDATE ai_successful_turns SET checked = 1 WHERE run_id = ? AND turn_id = ?').run(runId, turnId);
  }

  forgetSuccessfulTurn(runId: string, turnId: string): void {
    this.database.prepare('DELETE FROM ai_successful_turns WHERE run_id = ? AND turn_id = ?').run(runId, turnId);
  }

  taskRun(taskId: string): TaskRun | undefined {
    const run = this.database.prepare(`
      SELECT id, status, host_id AS hostId, agent_id AS agentId, session_confirmed AS confirmed
      FROM ai_runs WHERE task_id = ? ORDER BY rowid DESC LIMIT 1
    `).get(taskId) as { id: string; status: AiRunStatus; hostId: string | null; agentId: string; confirmed: number } | undefined;
    if (!run) return undefined;
    return {
      id: run.id, status: run.status,
      session: run.confirmed && run.hostId ? sessionLinks(run.hostId, run.agentId) : null,
    };
  }

  acceptReport(run: LaunchIntent, turnId: string, text: string, createdAt: string): boolean {
    return this.transaction(() => {
      const inserted = this.database.prepare(`
        INSERT INTO ai_reports (run_id, turn_id, text, created_at)
        SELECT id, ?, ?, ? FROM ai_runs
        WHERE id = ? AND host_id = ? AND agent_id = ? AND task_id = ?
          AND rowid = (SELECT MAX(rowid) FROM ai_runs WHERE task_id = ?)
          AND EXISTS (SELECT 1 FROM tasks WHERE id = ai_runs.task_id AND owner = 'ai' AND completed_at IS NULL)
        ON CONFLICT(run_id) DO NOTHING
      `).run(turnId, text, createdAt, run.id, run.hostId, run.agentId, run.taskId, run.taskId);
      if (!inserted.changes) return false;

      this.database.prepare(`
        UPDATE tasks SET completed_at = ? WHERE id = ? AND completed_at IS NULL
      `).run(createdAt, run.taskId);
      this.database.prepare("UPDATE ai_runs SET status = 'completed', session_confirmed = 1 WHERE id = ?").run(run.id);
      return true;
    });
  }

  pendingReports(): AiReport[] {
    return (this.database.prepare(reportProjection + `
      WHERE ai_reports.reviewed_at IS NULL ORDER BY ai_reports.created_at DESC, ai_reports.rowid DESC
    `).all() as unknown as ReportRow[]).map(reportFromRow);
  }

  topicReports(topicId: string): AiReport[] {
    return (this.database.prepare(reportProjection + `
      WHERE ai_runs.topic_id = ? ORDER BY ai_reports.created_at, ai_reports.rowid
    `).all(topicId) as unknown as ReportRow[]).map(reportFromRow);
  }

  report(id: string): AiReport | null {
    const row = this.database.prepare(reportProjection + 'WHERE ai_reports.run_id = ?').get(id) as ReportRow | undefined;
    return row ? reportFromRow(row) : null;
  }

  reviewReport(id: string, reviewedAt: string): boolean {
    return Boolean(this.database.prepare(`
      UPDATE ai_reports SET reviewed_at = COALESCE(reviewed_at, ?) WHERE run_id = ?
    `).run(reviewedAt, id).changes);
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
