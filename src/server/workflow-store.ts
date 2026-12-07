import { immediateTransaction } from './sqlite-transaction.ts';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { PaseoBrowserOrigin } from '../domain/ai.ts';
import type { CapturePreview, Library, Task, TaskOwner, ThreadNote, Topic, TopicNoteKind } from '../domain/workflow.ts';
import { AiStore } from './ai-store.ts';
import { ReminderStore } from './reminder-store.ts';
import { InitiativeStore } from './initiative-store.ts';
import { FocusStore } from './focus-store.ts';
import { ThinkingStore } from './thinking-store.ts';
import { UsageReviewStore } from './usage-review-store.ts';

import { WorkspaceCleanupStore } from './workspace-cleanup-store.ts';
import { WayfinderStore } from './wayfinder-store.ts';

type EntrySave =
  | { status: 'created' | 'replayed'; topic: Topic }
  | { status: 'conflict' };

export class WorkflowStore {
  private readonly database: DatabaseSync;
  readonly ai: AiStore;
  readonly wayfinder: WayfinderStore;
  readonly workspaceCleanup: WorkspaceCleanupStore;
  readonly thinking: ThinkingStore;
  readonly usageReview: UsageReviewStore;
  readonly reminders: ReminderStore;
  private readonly initiatives: InitiativeStore;
  readonly focus: FocusStore;

  constructor(databasePath: string, draftBrowser?: PaseoBrowserOrigin) {
    if (databasePath !== ':memory:') mkdirSync(dirname(databasePath), { recursive: true });

    this.database = new DatabaseSync(databasePath, { timeout: 5000 });
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS topics (
        id TEXT PRIMARY KEY,
        title TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS captures (
        id TEXT PRIMARY KEY,
        topic_id TEXT NOT NULL REFERENCES topics(id),
        text TEXT NOT NULL,
        created_at TEXT NOT NULL,
        request_id TEXT NOT NULL UNIQUE,
        is_original INTEGER NOT NULL CHECK (is_original IN (0, 1))
      ) STRICT;
      CREATE INDEX IF NOT EXISTS captures_by_topic ON captures(topic_id, created_at);
      CREATE UNIQUE INDEX IF NOT EXISTS original_captures_by_topic
        ON captures(topic_id) WHERE is_original = 1;
      CREATE TABLE IF NOT EXISTS topic_revisits (
        topic_id TEXT NOT NULL REFERENCES topics(id),
        visited_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS topic_revisits_by_topic ON topic_revisits(topic_id, visited_at);
      CREATE TABLE IF NOT EXISTS topic_thread_entries (
        id TEXT PRIMARY KEY,
        topic_id TEXT NOT NULL REFERENCES topics(id),
        kind TEXT NOT NULL CHECK (kind IN ('capture', 'reflection', 'takeaway')),
        created_at TEXT NOT NULL,
        capture_id TEXT UNIQUE REFERENCES captures(id),
        text TEXT,
        request_id TEXT UNIQUE,
        CHECK ((kind = 'capture' AND capture_id IS NOT NULL AND text IS NULL AND request_id IS NULL)
          OR (kind <> 'capture' AND capture_id IS NULL AND text IS NOT NULL AND request_id IS NOT NULL))
      ) STRICT;
      CREATE INDEX IF NOT EXISTS thread_entries_by_topic ON topic_thread_entries(topic_id, created_at);
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        topic_id TEXT NOT NULL REFERENCES topics(id),
        text TEXT NOT NULL,
        owner TEXT NOT NULL CHECK (owner IN ('user', 'ai')),
        created_at TEXT NOT NULL,
        completed_at TEXT,
        request_id TEXT NOT NULL UNIQUE
      ) STRICT;
      CREATE INDEX IF NOT EXISTS tasks_by_topic ON tasks(topic_id, created_at);
    `);
    immediateTransaction(this.database, () => {
      if (!this.database.prepare("PRAGMA table_info('topics')").all().some(column => column.name === 'archived_at')) {
        this.database.exec('ALTER TABLE topics ADD COLUMN archived_at TEXT');
      }
    });
    this.ai = new AiStore(this.database, draftBrowser);
    this.wayfinder = new WayfinderStore(this.database);
    this.workspaceCleanup = new WorkspaceCleanupStore(this.database);
    this.thinking = new ThinkingStore(this.database, this.ai);
    this.reminders = new ReminderStore(this.database);
    this.initiatives = new InitiativeStore(this.database);
    this.focus = new FocusStore(this.database);
    this.usageReview = new UsageReviewStore(this.database);
  }

  startInitiative(topicId: string, title: string, summary: string, specReference: string | null, createdAt: string) {
    return immediateTransaction(this.database, () => {
      const result = this.initiatives.start(topicId, title, summary, specReference, createdAt);
      return result && { created: result.created, topic: this.getTopic(result.id)! };
    });
  }

  linkInitiativeSpec(topicId: string, reference: string, now: string) {
    return immediateTransaction(this.database, () => {
      const status = this.initiatives.linkSpec(topicId, reference, now);
      return { status, topic: status === 'saved' ? this.getTopic(topicId)! : null };
    });
  }

  approveInitiativeSpec(topicId: string, now: string) {
    return immediateTransaction(this.database, () => {
      const status = this.initiatives.approveSpec(topicId, now);
      return { status, topic: status === 'saved' ? this.getTopic(topicId)! : null };
    });
  }

  getInitiative(topicId: string) {
    return this.initiatives.get(topicId);
  }

  saveCapture(text: string, requestId: string, createdAt: string): EntrySave {
    return immediateTransaction(this.database, () => {
      const existing = this.findCaptureRequest(requestId);
      if (existing) {
        if (existing.text !== text || existing.isOriginal !== 1) return { status: 'conflict' };
        return { status: 'replayed', topic: this.getTopic(String(existing.topicId))! };
      }

      const topicId = randomUUID();
      this.database.prepare('INSERT INTO topics (id) VALUES (?)').run(topicId);
      this.insertCapture(topicId, text, requestId, createdAt, true);
      return { status: 'created', topic: this.getTopic(topicId)! };
    });
  }

  saveRelatedCapture(topicId: string, text: string, requestId: string, createdAt: string): EntrySave | null {
    return immediateTransaction(this.database, () => {
      if (!this.database.prepare('SELECT id FROM topics WHERE id = ?').get(topicId)) return null;

      const existing = this.findCaptureRequest(requestId);
      if (existing) {
        if (existing.text !== text || existing.topicId !== topicId || existing.isOriginal !== 0) {
          return { status: 'conflict' };
        }
        return { status: 'replayed', topic: this.getTopic(topicId)! };
      }

      const id = this.insertCapture(topicId, text, requestId, createdAt, false);
      this.database.prepare(`
        INSERT INTO topic_thread_entries (id, topic_id, kind, created_at, capture_id)
        VALUES (?, ?, 'capture', ?, ?)
      `).run(id, topicId, createdAt, id);
      return { status: 'created', topic: this.getTopic(topicId)! };
    });
  }

  addTopicNote(topicId: string, kind: TopicNoteKind, text: string, requestId: string, createdAt: string): EntrySave | null {
    return immediateTransaction(this.database, () => {
      if (!this.database.prepare('SELECT id FROM topics WHERE id = ?').get(topicId)) return null;

      const existing = this.database.prepare(`
        SELECT topic_id AS topicId, kind, text FROM topic_thread_entries WHERE request_id = ?
      `).get(requestId);
      if (existing) {
        if (existing.topicId !== topicId || existing.kind !== kind || existing.text !== text) {
          return { status: 'conflict' };
        }
        return { status: 'replayed', topic: this.getTopic(topicId)! };
      }

      this.database.prepare(`
        INSERT INTO topic_thread_entries (id, topic_id, kind, text, created_at, request_id)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(randomUUID(), topicId, kind, text, createdAt, requestId);
      return { status: 'created', topic: this.getTopic(topicId)! };
    });
  }

  renameTopic(id: string, title: string): Topic | null {
    return immediateTransaction(this.database, () => {
      this.database.prepare('UPDATE topics SET title = ? WHERE id = ?').run(title, id);
      return this.getTopic(id);
    });
  }

  addTask(topicId: string, text: string, owner: TaskOwner, requestId: string, createdAt: string): EntrySave | null {
    return immediateTransaction(this.database, () => this.writeTask(topicId, text, owner, requestId, createdAt));
  }

  addUsageReviewTasks(tasks: { captureId: string; text: string; requestId: string }[], createdAt: string) {
    return immediateTransaction(this.database, () => {
      const findTopic = this.database.prepare(`
        SELECT topics.id FROM captures JOIN topics ON topics.id = captures.topic_id
        WHERE captures.id = ? AND topics.archived_at IS NULL
      `);
      const resolved = tasks.map(task => ({ ...task, topicId: findTopic.get(task.captureId)?.id }));
      if (resolved.some(({ topicId }) => !topicId)) return false;
      for (const { topicId, text, requestId } of resolved) {
        const saved = this.writeTask(String(topicId), text, 'user', requestId, createdAt);
        if (!saved || saved.status === 'conflict') throw new Error('Could not create usage review task.');
      }
      return true;
    });
  }

  private writeTask(topicId: string, text: string, owner: TaskOwner, requestId: string, createdAt: string): EntrySave | null {
    if (!this.database.prepare('SELECT id FROM topics WHERE id = ?').get(topicId)) return null;

    const existing = this.database.prepare(`
      SELECT topic_id AS topicId, text, owner FROM tasks WHERE request_id = ?
    `).get(requestId);
    if (existing) {
      if (existing.topicId !== topicId || existing.text !== text || existing.owner !== owner) {
        return { status: 'conflict' };
      }
      return { status: 'replayed', topic: this.getTopic(topicId)! };
    }

    this.database.prepare(`
      INSERT INTO tasks (id, topic_id, text, owner, created_at, request_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(randomUUID(), topicId, text, owner, createdAt, requestId);
    return { status: 'created', topic: this.getTopic(topicId)! };
  }

  completeTask(topicId: string, taskId: string, completedAt: string): Topic | null {
    return immediateTransaction(this.database, () => {
      const task = this.database.prepare(`
        SELECT completed_at AS completedAt FROM tasks WHERE topic_id = ? AND id = ?
      `).get(topicId, taskId);
      if (!task) return null;

      if (task.completedAt === null) {
        this.database.prepare(`
          UPDATE tasks SET completed_at = ? WHERE topic_id = ? AND id = ?
        `).run(completedAt, topicId, taskId);
      }
      return this.getTopic(topicId);
    });
  }

  getTopic(id: string): Topic | null {
    const topic = this.database.prepare(`
      SELECT id, title, archived_at AS archivedAt, (
        SELECT MAX(visited_at) FROM topic_revisits WHERE topic_id = topics.id
      ) AS lastRevisitedAt
      FROM topics WHERE id = ?
    `).get(id) as Omit<Topic, 'captures' | 'thread' | 'initiative'> | undefined;
    if (!topic) return null;

    const notes = this.database.prepare(`
      SELECT id, text, createdAt, kind FROM (
        SELECT captures.id, captures.text, captures.created_at AS createdAt,
          CASE captures.is_original WHEN 1 THEN 'original-capture' ELSE 'capture' END AS kind,
          topic_thread_entries.rowid AS entry_order, captures.rowid AS capture_order
        FROM captures
        LEFT JOIN topic_thread_entries ON topic_thread_entries.capture_id = captures.id
        WHERE captures.topic_id = ?
        UNION ALL
        SELECT id, text, created_at, kind, rowid, NULL
        FROM topic_thread_entries WHERE topic_id = ? AND kind <> 'capture'
      ) ORDER BY createdAt, entry_order, capture_order
    `).all(id, id) as unknown as ThreadNote[];
    const tasks = this.database.prepare(`
      SELECT id, text, 'task' AS kind, owner, created_at AS createdAt, completed_at AS completedAt,
        CASE WHEN completed_at IS NULL THEN 'open' ELSE 'done' END AS status
      FROM tasks WHERE topic_id = ? ORDER BY created_at, rowid
    `).all(id) as unknown as Task[];
    const sources = this.thinking.taskSources(id);
    for (const task of tasks) {
      const run = this.ai.taskRun(task.id);
      if (run) task.run = run;
      if (this.ai.isTicketDraftTask(task.id)) task.ticketDraft = true;
      const sourceCaptureId = sources.get(task.id);
      if (sourceCaptureId) task.sourceCaptureId = sourceCaptureId;
    }
    // Undated legacy thinking runs lead the Thread in recorded order; dated entries stay
    // chronological. The sort is stable, so equal keys keep their source order.
    const thread = [...notes, ...this.initiatives.entries(id), ...tasks, ...this.ai.topicReports(id), ...this.thinking.plans(id), ...this.thinking.runs(id), ...this.wayfinder.thread(id)]
      .sort((a, b) => Number(b.createdAt === null) - Number(a.createdAt === null) || a.createdAt?.localeCompare(b.createdAt ?? '') || 0);
    const captures = notes
      .filter(({ kind }) => kind === 'original-capture' || kind === 'capture')
      .map(({ id, text, createdAt }) => ({ id, text, createdAt }));
    const wayfinder = this.wayfinder.sessions(id);
    const deletionBlocker = topic.archivedAt && this.topicDeletionBlocker(id);
    return {
      ...topic, captures, thread, initiative: this.initiatives.get(id),
      ...(wayfinder.length ? { wayfinder } : {}),
      ...(deletionBlocker ? { deletionBlocker } : {}),
    };
  }

  isTopicArchived(id: string): boolean {
    return typeof this.database.prepare('SELECT archived_at FROM topics WHERE id = ?').get(id)?.archived_at === 'string';
  }

  setTopicArchived(id: string, archivedAt: string | null): Topic | null {
    return immediateTransaction(this.database, () => {
      this.database.prepare('UPDATE topics SET archived_at = CASE WHEN ? IS NULL THEN NULL ELSE COALESCE(archived_at, ?) END WHERE id = ?')
        .run(archivedAt, archivedAt, id);
      if (archivedAt !== null) this.focus.clearTopic(id);
      return this.getTopic(id);
    });
  }

  private readonly topicWork = new Map<string, number>();

  async duringTopicWork<T>(id: string, work: () => Promise<T>): Promise<T> {
    this.topicWork.set(id, (this.topicWork.get(id) ?? 0) + 1);
    try {
      return await work();
    } finally {
      const remaining = this.topicWork.get(id)! - 1;
      if (remaining) this.topicWork.set(id, remaining);
      else this.topicWork.delete(id);
    }
  }

  private topicDeletionBlocker(id: string): string | null {
    const unfinished = this.database.prepare(`
      SELECT 1 FROM ai_runs WHERE topic_id = ? AND status NOT IN ('completed', 'unfinished')
      UNION ALL
      SELECT 1 FROM thinking_sessions WHERE topic_id = ? AND status NOT IN ('ready', 'unfinished')
      UNION ALL
      SELECT 1 FROM wayfinder_runs WHERE topic_id = ? AND status NOT IN ('completed', 'no-map')
      LIMIT 1
    `).get(id, id, id);
    return (unfinished || this.topicWork.has(id)) ? 'Wait for work on this Topic to finish before deleting it.' : null;
  }

  deleteTopic(id: string) {
    return immediateTransaction(this.database, () => {
      const topic = this.database.prepare('SELECT archived_at FROM topics WHERE id = ?').get(id);
      if (!topic) return 'missing';
      if (topic.archived_at === null) return 'Archive this Topic before deleting it.';

      const blocker = this.topicDeletionBlocker(id);
      if (blocker) return blocker;

      this.focus.clearTopic(id);
      this.workspaceCleanup.enqueueExclusiveWorkspaces(id);
      this.wayfinder.deleteTopicRuns(id);
      this.thinking.deleteTopicSessions(id);
      this.ai.deleteTopicRuns(id);
      this.database.prepare('DELETE FROM topic_revisits WHERE topic_id = ?').run(id);
      this.database.prepare('DELETE FROM topic_thread_entries WHERE topic_id = ?').run(id);
      this.database.prepare('DELETE FROM tasks WHERE topic_id = ?').run(id);
      this.database.prepare('UPDATE initiatives SET source_topic_id = NULL WHERE source_topic_id = ?').run(id);
      this.database.prepare('DELETE FROM initiatives WHERE topic_id = ?').run(id);
      this.database.prepare('DELETE FROM captures WHERE topic_id = ?').run(id);
      this.database.prepare('DELETE FROM topics WHERE id = ?').run(id);
      return 'deleted';
    });
  }

  getArchivedTopics(): CapturePreview[] {
    return this.database.prepare(`
      SELECT topics.id AS topicId, topics.title, COALESCE(captures.text, initiatives.summary, '') AS preview,
        COALESCE(captures.created_at, initiatives.created_at, topics.archived_at) AS createdAt
      FROM topics
      LEFT JOIN captures ON captures.topic_id = topics.id AND captures.is_original = 1
      LEFT JOIN initiatives ON initiatives.topic_id = topics.id
      WHERE topics.archived_at IS NOT NULL
      ORDER BY topics.archived_at DESC, topics.rowid DESC
    `).all() as unknown as CapturePreview[];
  }

  getLibrary(): Library {
    const captures = this.database.prepare(`
      SELECT topic_id AS topicId, topics.title, captures.text AS preview, created_at AS createdAt
      FROM captures JOIN topics ON topics.id = captures.topic_id
      WHERE is_original = 1 AND topics.archived_at IS NULL ORDER BY created_at DESC, captures.rowid DESC
    `).all() as unknown as CapturePreview[];
    return { captures, initiatives: this.initiatives.previews() };
  }

  recordTopicRevisit(topicId: string, visitedAt: string): boolean {
    const result = this.database.prepare(`
      INSERT INTO topic_revisits (topic_id, visited_at)
      SELECT id, ? FROM topics WHERE id = ?
    `).run(visitedAt, topicId);
    return result.changes > 0;
  }

  revisitTopic(id: string, visitedAt: string): Topic | null {
    return immediateTransaction(this.database, () => {
      const topic = this.getTopic(id);
      if (topic) this.recordTopicRevisit(id, visitedAt);
      return topic;
    });
  }

  close(): void {
    this.database.close();
  }

  private findCaptureRequest(requestId: string) {
    return this.database.prepare(`
      SELECT topic_id AS topicId, text, is_original AS isOriginal
      FROM captures WHERE request_id = ?
    `).get(requestId);
  }

  private insertCapture(topicId: string, text: string, requestId: string, createdAt: string, original: boolean) {
    const id = randomUUID();
    this.database.prepare(`
      INSERT INTO captures (id, topic_id, text, created_at, request_id, is_original)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, topicId, text, createdAt, requestId, Number(original));
    return id;
  }
}
