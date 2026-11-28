import { immediateTransaction } from './sqlite-transaction.ts';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { sessionLinks, type AiReport, type AiRunStatus, type PaseoBrowserOrigin, type TaskRun } from '../domain/ai.ts';
import type { Task, Topic } from '../domain/workflow.ts';
import { topicContext } from './topic-context.ts';
import { ticketLink, type TicketProposal } from './ticket-drafting.ts';
import type { LaunchIntent, RunIntent, WorkspaceIntent } from './paseo-adapter.ts';

interface AiConfiguration {
  repository: string;
  projectId?: string;
  model?: string;
  resultDirectory?: string;
}

type ReportRow = Omit<AiReport, 'kind' | 'session'> & { hostId: string; agentId: string; referencesJson: string | null };

const reportProjection = `
  SELECT ai_reports.run_id AS id, ai_runs.topic_id AS topicId, ai_runs.task AS title,
    ai_reports.text, ai_reports.created_at AS createdAt, ai_reports.reviewed_at AS reviewedAt,
    ai_runs.host_id AS hostId, ai_runs.agent_id AS agentId, ticket_draft_reports.references_json AS referencesJson
  FROM ai_reports JOIN ai_runs ON ai_reports.run_id = ai_runs.id
  LEFT JOIN ticket_draft_reports ON ticket_draft_reports.run_id = ai_reports.run_id
`;

function reportFromRow({ hostId, agentId, referencesJson, ...report }: ReportRow, draftBrowser?: PaseoBrowserOrigin): AiReport {
  const references = referencesJson ? JSON.parse(referencesJson) as string[] : null;
  return { ...report, kind: 'report', session: sessionLinks(hostId, agentId, draftBrowser),
    ...(references && { tickets: references.map((reference, index) => ticketLink(report.id, reference, index)) }) };
}

type Workspace = WorkspaceIntent & { hostId: string | null; established: number };
export type RecoverableRun = RunIntent & { hostId: string | null; sessionConfirmed: number; dispatched: number; status: AiRunStatus };
type BeginRun = { status: 'ineligible' } | { status: 'existing' | 'created'; run: RecoverableRun };

export class AiStore {
  private readonly database: DatabaseSync;
  private readonly draftBrowser?: PaseoBrowserOrigin;

  constructor(database: DatabaseSync, draftBrowser?: PaseoBrowserOrigin) {
    this.database = database;
    this.draftBrowser = draftBrowser;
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
      CREATE TABLE IF NOT EXISTS ticket_draft_tasks (
        topic_id TEXT PRIMARY KEY REFERENCES topics(id),
        task_id TEXT NOT NULL UNIQUE REFERENCES tasks(id),
        spec_reference TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS ticket_proposals (
        run_id TEXT PRIMARY KEY REFERENCES ai_runs(id),
        turn_id TEXT NOT NULL,
        revision TEXT NOT NULL,
        proposal_json TEXT NOT NULL,
        approved INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE TABLE IF NOT EXISTS ai_reports (
        run_id TEXT PRIMARY KEY REFERENCES ai_runs(id),
        turn_id TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL,
        reviewed_at TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS ticket_draft_reports (
        run_id TEXT PRIMARY KEY REFERENCES ai_reports(run_id),
        references_json TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS ai_successful_turns (
        run_id TEXT NOT NULL REFERENCES ai_runs(id),
        turn_id TEXT NOT NULL,
        checked INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (run_id, turn_id)
      ) STRICT;
    `);
    if (!database.prepare("SELECT 1 FROM pragma_table_info('ai_runs') WHERE name = 'result_path'").get()) {
      immediateTransaction(this.database, () => {
        if (!database.prepare("SELECT 1 FROM pragma_table_info('ai_runs') WHERE name = 'result_path'").get()) {
          database.exec('ALTER TABLE ai_runs ADD COLUMN result_path TEXT');
        }
      });
    }
    immediateTransaction(this.database, () => {
      if (!database.prepare("SELECT 1 FROM pragma_table_info('ai_runs') WHERE name = 'dispatched'").get()) {
        database.exec(`
          ALTER TABLE ai_runs ADD COLUMN dispatched INTEGER NOT NULL DEFAULT 0;
        `);
      }
      if (!database.prepare("SELECT 1 FROM pragma_table_info('ai_runs') WHERE name = 'sidecar_blocked'").get()) {
        database.exec(`
          ALTER TABLE ai_runs ADD COLUMN sidecar_blocked INTEGER NOT NULL DEFAULT 0;
          UPDATE ai_runs SET sidecar_blocked = 1 WHERE status = 'unfinished';
        `);
      }
      if (!database.prepare("SELECT 1 FROM pragma_table_info('ticket_proposals') WHERE name = 'approval_turn_id'").get()) {
        database.exec('ALTER TABLE ticket_proposals ADD COLUMN approval_turn_id TEXT');
      }
      if (!database.prepare("SELECT 1 FROM pragma_table_info('ai_runs') WHERE name = 'draft_workspace_id'").get()) {
        database.exec('ALTER TABLE ai_runs ADD COLUMN draft_workspace_id TEXT');
      }
      if (!database.prepare("SELECT 1 FROM pragma_table_info('ai_runs') WHERE name = 'draft_workspace_established'").get()) {
        database.exec('ALTER TABLE ai_runs ADD COLUMN draft_workspace_established INTEGER NOT NULL DEFAULT 0');
      }
    });
  }

  establishDraftWorkspace(run: LaunchIntent): void {
    this.database.prepare(`
      UPDATE ai_runs SET draft_workspace_established = 1 WHERE id = ? AND host_id = ? AND draft_workspace_id = ?
    `).run(run.id, run.hostId, run.workspaceId);
  }

  deleteTopicRuns(topicId: string): void {
    const topicRuns = 'SELECT id FROM ai_runs WHERE topic_id = ?';
    for (const table of ['ticket_draft_reports', 'ai_reports', 'ticket_proposals', 'ai_successful_turns']) {
      this.database.prepare(`DELETE FROM ${table} WHERE run_id IN (${topicRuns})`).run(topicId);
    }
    this.database.prepare('DELETE FROM ai_runs WHERE topic_id = ?').run(topicId);
    this.database.prepare('DELETE FROM ticket_draft_tasks WHERE topic_id = ?').run(topicId);
    this.database.prepare('DELETE FROM ai_workspaces WHERE topic_id = ?').run(topicId);
  }

  begin(topic: Topic, task: Task, config: AiConfiguration, createdAt: string, includedTopics: Topic[] = []): BeginRun {
    return immediateTransaction(this.database, () => this.beginRun(topic, task.id, task.text, config, createdAt, includedTopics));
  }

  beginTicketDraft(topic: Topic, reference: string, config: AiConfiguration, createdAt: string, separateWorkspace: boolean): BeginRun {
    return immediateTransaction(this.database, () => {
      const text = 'Draft implementation tickets';
      const existing = this.database.prepare('SELECT task_id AS id FROM ticket_draft_tasks WHERE topic_id = ?')
        .get(topic.id) as { id: string } | undefined;
      const id = existing?.id ?? randomUUID();
      if (!existing) {
        this.database.prepare("INSERT INTO tasks (id, topic_id, text, owner, created_at, request_id) VALUES (?, ?, ?, 'ai', ?, ?)")
          .run(id, topic.id, text, createdAt, id);
        this.database.prepare('INSERT INTO ticket_draft_tasks (topic_id, task_id, spec_reference) VALUES (?, ?, ?)')
          .run(topic.id, id, reference);
      }
      return this.beginRun(topic, id, text, config, createdAt, [], separateWorkspace);
    });
  }

  isTicketDraftTask(taskId: string): boolean {
    return Boolean(this.database.prepare('SELECT 1 FROM ticket_draft_tasks WHERE task_id = ?').get(taskId));
  }

  private beginRun(topic: Topic, taskId: string, taskText: string, config: AiConfiguration, createdAt: string, includedTopics: Topic[] = [], separateWorkspace = false): BeginRun {
    const eligible = this.database.prepare(`
      SELECT 1 FROM tasks WHERE id = ? AND topic_id = ? AND owner = 'ai' AND completed_at IS NULL
    `).get(taskId, topic.id);
    if (!eligible) return { status: 'ineligible' };
    const draft = this.database.prepare('SELECT spec_reference AS specReference FROM ticket_draft_tasks WHERE task_id = ?')
      .get(taskId) as { specReference: string } | undefined;
    const current = this.recoverableRuns(taskId)[0];
    if (current && (draft || !current.dispatched || current.status !== 'unfinished')) return { status: 'existing', run: current };

    const workspace = this.reserveWorkspace(topic, config);
    const id = randomUUID();
    const draftWorkspaceId = separateWorkspace ? 'wks_' + randomBytes(8).toString('hex') : null;
    const run: RunIntent = {
      id, topicId: topic.id, taskId, task: taskText, agentId: randomUUID(),
      resultPath: !draft && config.resultDirectory ? join(config.resultDirectory, id + '.json') : null,
      model: config.model ?? null, workspaceId: draftWorkspaceId ?? workspace.workspaceId,
      ...(draft && { ticketDraft: { ...draft, repository: workspace.repository } }),
      context: draft ? '' : JSON.stringify({
        selectedTaskId: taskId, currentTopic: topicContext(topic), includedTopics: includedTopics.map(topicContext),
      }),
    };
    this.database.prepare(`
      INSERT INTO ai_runs (id, topic_id, task_id, task, context, agent_id, model, result_path, status, created_at, draft_workspace_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'starting', ?, ?)
    `).run(run.id, run.topicId, run.taskId, run.task, run.context, run.agentId, run.model, run.resultPath ?? null, createdAt, draftWorkspaceId);
    return { status: 'created', run: { ...run, hostId: null, sessionConfirmed: 0, dispatched: 0, status: 'starting' } };
  }

  bindLaunch(run: RunIntent, hostId: string, model: string): LaunchIntent {
    return immediateTransaction(this.database, () => {
      if (this.workspace(run.topicId)?.workspaceId === run.workspaceId) this.bindWorkspace(run.topicId, hostId);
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
      UPDATE ai_runs SET session_confirmed = 1, dispatched = 1,
        status = CASE WHEN status IN ('starting', 'launch-uncertain') THEN 'running' ELSE status END
      WHERE id = ? AND host_id = ? AND agent_id = ?
    `).run(run.id, run.hostId, run.agentId);
  }

  markLaunchUncertain(run: LaunchIntent, found: boolean): void {
    this.database.prepare(`
      UPDATE ai_runs SET status = CASE WHEN status = 'unfinished' THEN status ELSE 'launch-uncertain' END,
        session_confirmed = MAX(session_confirmed, ?)
      WHERE id = ? AND status <> 'completed'
    `).run(Number(found), run.id);
  }

  recoverableRuns(taskId?: string): RecoverableRun[] {
    const rows = this.database.prepare(`
      SELECT r.id, r.topic_id AS topicId, r.task_id AS taskId, r.task, r.context, r.agent_id AS agentId,
        r.model, r.result_path AS resultPath, r.host_id AS hostId, r.session_confirmed AS sessionConfirmed,
        r.status, r.dispatched, COALESCE(r.draft_workspace_id, w.workspace_id) AS workspaceId, w.repository, d.spec_reference AS specReference
      FROM ai_runs r JOIN ai_workspaces w ON w.topic_id = r.topic_id JOIN tasks t ON t.id = r.task_id
      LEFT JOIN ticket_draft_tasks d ON d.task_id = r.task_id
      WHERE t.owner = 'ai' AND t.completed_at IS NULL AND r.status <> 'completed'
        AND r.rowid = (SELECT MAX(rowid) FROM ai_runs WHERE task_id = r.task_id)
        AND (? IS NULL OR r.task_id = ?)
    `).all(taskId ?? null, taskId ?? null) as unknown as (RecoverableRun & { specReference: string | null; repository: string })[];
    return rows.map(({ specReference, repository, ...run }) =>
      specReference ? { ...run, ticketDraft: { specReference, repository } } : run);
  }

  setStatus(runId: string, status: AiRunStatus): void {
    this.database.prepare(`
      UPDATE ai_runs SET status = ? WHERE id = ? AND status <> 'completed'
        AND NOT (status = 'unfinished' AND sidecar_blocked = 1 AND ? = 'awaiting-reply')
    `).run(status, runId, status);
  }

  failTurn(runId: string, turnId: string): void {
    immediateTransaction(this.database, () => {
      this.forgetSuccessfulTurn(runId, turnId);
      this.database.prepare("UPDATE ai_runs SET status = 'unfinished', sidecar_blocked = 1 WHERE id = ? AND status <> 'completed'").run(runId);
    });
  }

  canRecoverSidecar(runId: string): boolean {
    return Boolean(this.database.prepare('SELECT 1 FROM ai_runs WHERE id = ? AND sidecar_blocked = 0').get(runId));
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

  checkedDraftTurns(runId: string): string[] {
    const rows = this.database.prepare('SELECT turn_id AS turnId FROM ai_successful_turns WHERE run_id = ? AND checked = 1')
      .all(runId) as { turnId: string }[];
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
      session: run.confirmed && run.hostId ? sessionLinks(run.hostId, run.agentId, this.draftBrowser) : null,
    };
  }

  acceptReport(run: LaunchIntent, turnId: string, text: string, createdAt: string, tickets?: string[]): boolean {
    return immediateTransaction(this.database, () => {
      const inserted = this.database.prepare(`
        INSERT INTO ai_reports (run_id, turn_id, text, created_at)
        SELECT id, ?, ?, ? FROM ai_runs
        WHERE id = ? AND host_id = ? AND agent_id = ? AND task_id = ?
          AND rowid = (SELECT MAX(rowid) FROM ai_runs WHERE task_id = ?)
          AND EXISTS (SELECT 1 FROM tasks WHERE id = ai_runs.task_id AND owner = 'ai' AND completed_at IS NULL)
        ON CONFLICT(run_id) DO NOTHING
      `).run(turnId, text, createdAt, run.id, run.hostId, run.agentId, run.taskId, run.taskId);
      if (!inserted.changes) return false;
      if (tickets) {
        this.database.prepare('INSERT INTO ticket_draft_reports (run_id, references_json) VALUES (?, ?)')
          .run(run.id, JSON.stringify(tickets));
      }

      this.database.prepare(`
        UPDATE tasks SET completed_at = ? WHERE id = ? AND completed_at IS NULL
      `).run(createdAt, run.taskId);
      this.database.prepare("UPDATE ai_runs SET status = 'completed', session_confirmed = 1 WHERE id = ?").run(run.id);
      return true;
    });
  }

  saveTicketProposal(runId: string, turnId: string, proposal: TicketProposal): void {
    this.database.prepare(`
      INSERT INTO ticket_proposals (run_id, turn_id, revision, proposal_json)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(run_id) DO UPDATE SET turn_id = excluded.turn_id, revision = excluded.revision,
        proposal_json = excluded.proposal_json WHERE approval_turn_id IS NULL AND ticket_proposals.turn_id <> excluded.turn_id
    `).run(runId, turnId, proposal.revision, JSON.stringify(proposal));
  }

  ticketProposal(runId: string) {
    const row = this.database.prepare(`
      SELECT turn_id AS turnId, proposal_json AS json, approval_turn_id AS approvalTurnId
      FROM ticket_proposals WHERE run_id = ?
    `).get(runId) as { turnId: string; json: string; approvalTurnId: string | null } | undefined;
    return row && { ...row, proposal: JSON.parse(row.json) as TicketProposal };
  }

  approveTicketProposal(runId: string, revision: string, turnId: string): boolean {
    return Boolean(this.database.prepare(`
      UPDATE ticket_proposals SET approved = 1, approval_turn_id = ?
      WHERE run_id = ? AND revision = ? AND approval_turn_id IS NULL AND turn_id <> ?
    `).run(turnId, runId, revision, turnId).changes);
  }

  ticketReference(reportId: string, index: number) {
    const row = this.database.prepare(`
      SELECT d.references_json AS referencesJson, w.repository
      FROM ticket_draft_reports d JOIN ai_runs r ON r.id = d.run_id
      JOIN ai_workspaces w ON w.topic_id = r.topic_id
      WHERE d.run_id = ?
    `).get(reportId) as { referencesJson: string; repository: string } | undefined;
    if (!row) return null;
    const reference = (JSON.parse(row.referencesJson) as string[])[index];
    return reference ? { repository: row.repository, reference } : null;
  }

  pendingReports(): AiReport[] {
    return (this.database.prepare(reportProjection + `
      JOIN topics ON topics.id = ai_runs.topic_id
      WHERE ai_reports.reviewed_at IS NULL AND topics.archived_at IS NULL
      ORDER BY ai_reports.created_at DESC, ai_reports.rowid DESC
    `).all() as unknown as ReportRow[]).map(row => reportFromRow(row, this.draftBrowser));
  }

  topicReports(topicId: string): AiReport[] {
    return (this.database.prepare(reportProjection + `
      WHERE ai_runs.topic_id = ? ORDER BY ai_reports.created_at, ai_reports.rowid
    `).all(topicId) as unknown as ReportRow[]).map(row => reportFromRow(row, this.draftBrowser));
  }

  report(id: string): AiReport | null {
    const row = this.database.prepare(reportProjection + 'WHERE ai_reports.run_id = ?').get(id) as ReportRow | undefined;
    return row ? reportFromRow(row, this.draftBrowser) : null;
  }

  reviewReport(id: string, reviewedAt: string): boolean {
    return Boolean(this.database.prepare(`
      UPDATE ai_reports SET reviewed_at = COALESCE(reviewed_at, ?) WHERE run_id = ?
    `).run(reviewedAt, id).changes);
  }
}
