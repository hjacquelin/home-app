import type { DatabaseSync } from 'node:sqlite';
import { sessionLinks } from '../domain/ai.ts';
import type { ReviewContext, ReviewResult, ReviewSelection, UsageActivity, UsageReview } from '../domain/usage-review.ts';

export class UsageReviewStore {
  private readonly database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.database = database;
    database.exec(`
      CREATE TABLE IF NOT EXISTS usage_reviews (
        id TEXT PRIMARY KEY,
        revision TEXT NOT NULL,
        context TEXT NOT NULL,
        status TEXT NOT NULL,
        host_id TEXT,
        agent_id TEXT,
        result TEXT
      ) STRICT;
    `);
  }

  activity(since: string, until: string): Pick<UsageActivity, 'captures' | 'revisits' | 'reflections'> {
    const captures = this.database.prepare(`
      SELECT captures.id, topic_id AS topicId, text, created_at AS createdAt
      FROM captures JOIN topics ON topics.id = captures.topic_id
      WHERE topics.archived_at IS NULL ORDER BY captures.created_at DESC, captures.rowid DESC
    `).all() as unknown as UsageActivity['captures'];
    const revisits = this.database.prepare(`
      SELECT topic_id AS topicId, visited_at AS visitedAt
      FROM topic_revisits JOIN topics ON topics.id = topic_revisits.topic_id
      WHERE topics.archived_at IS NULL AND visited_at BETWEEN ? AND ?
      ORDER BY visited_at DESC, topic_revisits.rowid DESC
    `).all(since, until) as unknown as UsageActivity['revisits'];
    const reflections = this.database.prepare(`
      SELECT topic_id AS topicId, text, created_at AS createdAt
      FROM topic_thread_entries JOIN topics ON topics.id = topic_thread_entries.topic_id
      WHERE topics.archived_at IS NULL AND kind = 'reflection' AND created_at BETWEEN ? AND ?
      ORDER BY created_at DESC, topic_thread_entries.rowid DESC
    `).all(since, until) as unknown as UsageActivity['reflections'];
    return { captures, revisits, reflections };
  }

  context(selection: ReviewSelection): ReviewContext | null {
    const findCapture = this.database.prepare(`
      SELECT captures.id, text, topic_id AS topicId FROM captures JOIN topics ON topics.id = captures.topic_id
      WHERE captures.id = ? AND topics.archived_at IS NULL
    `);
    const captures: ReviewContext['captures'] = [];
    const idsByTopic = new Map<string, string[]>();
    for (const id of selection.captureIds) {
      const row = findCapture.get(id) as { id: string; text: string; topicId: string } | undefined;
      if (!row) return null;
      captures.push({ id: row.id, text: row.text });
      const ids = idsByTopic.get(row.topicId) ?? [];
      ids.push(id);
      idsByTopic.set(row.topicId, ids);
    }
    if (!selection.reflections && !selection.takeaways) return { captures };

    const findNotes = this.database.prepare(`
      SELECT text FROM topic_thread_entries WHERE topic_id = ? AND kind = ? ORDER BY created_at, rowid
    `);
    const notes = Array.from(idsByTopic, ([topicId, captureIds]) => ({
      captureIds,
      ...(selection.reflections ? { reflections: findNotes.all(topicId, 'reflection').map(row => String(row.text)) } : {}),
      ...(selection.takeaways ? { takeaways: findNotes.all(topicId, 'takeaway').map(row => String(row.text)) } : {}),
    }));
    return { captures, notes };
  }

  revision(id: string) {
    return this.database.prepare('SELECT revision FROM usage_reviews WHERE id = ?').get(id)?.revision;
  }

  start(id: string, revision: string, context: string) {
    return this.database.prepare(`
      INSERT INTO usage_reviews (id, revision, context, status) VALUES (?, ?, ?, 'starting')
      ON CONFLICT(id) DO NOTHING
    `).run(id, revision, context).changes > 0;
  }

  status(id: string, status: string) {
    this.database.prepare("UPDATE usage_reviews SET status = ? WHERE id = ? AND status <> 'ready'").run(status, id);
  }

  latestId(): string | null {
    const row = this.database.prepare('SELECT id FROM usage_reviews ORDER BY rowid DESC LIMIT 1').get();
    return row ? String(row.id) : null;
  }

  session(id: string, hostId: string, agentId: string) {
    this.database.prepare('UPDATE usage_reviews SET host_id = ?, agent_id = ? WHERE id = ?').run(hostId, agentId, id);
  }

  receive(id: string, result: ReviewResult) {
    this.database.prepare(`
      UPDATE usage_reviews SET result = ?, status = 'ready' WHERE id = ? AND result IS NULL
    `).run(JSON.stringify(result), id);
  }

  review(id: string): UsageReview | null {
    const row = this.database.prepare(`
      SELECT status, host_id AS hostId, agent_id AS agentId, result FROM usage_reviews WHERE id = ?
    `).get(id) as { status: UsageReview['status']; hostId: string | null; agentId: string | null; result: string | null } | undefined;
    if (!row) return null;
    const result = row.result ? JSON.parse(row.result) as ReviewResult : null;
    const taskExists = this.database.prepare('SELECT 1 FROM tasks WHERE request_id = ?');
    const archivedCapture = this.database.prepare(`
      SELECT 1 FROM captures JOIN topics ON topics.id = captures.topic_id
      WHERE captures.id = ? AND topics.archived_at IS NOT NULL
    `);
    return {
      id, status: row.status, result,
      session: row.hostId && row.agentId ? sessionLinks(row.hostId, row.agentId) : null,
      createdTaskIds: result?.tasks.filter(task => taskExists.get(task.id)).map(task => task.id) ?? [],
      archivedTaskIds: result?.tasks.filter(task => archivedCapture.get(task.captureId)).map(task => task.id) ?? [],
    };
  }

  topicForCapture(id: string): string | null {
    const row = this.database.prepare('SELECT topic_id AS topicId FROM captures WHERE id = ?').get(id);
    return row ? String(row.topicId) : null;
  }
}
