import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Capture, CapturePreview, Library, Topic } from '../domain/workflow.ts';

type CaptureSave =
  | { status: 'created' | 'replayed'; topic: Topic }
  | { status: 'conflict' };

export class WorkflowStore {
  private readonly database: DatabaseSync;

  constructor(databasePath: string) {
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
    `);
  }

  saveCapture(text: string, requestId: string, createdAt: string): CaptureSave {
    return this.transaction(() => {
      const existing = this.database.prepare(`
        SELECT topic_id AS topicId, text, is_original AS isOriginal
        FROM captures WHERE request_id = ?
      `).get(requestId);
      if (existing) {
        if (existing.text !== text || existing.isOriginal !== 1) return { status: 'conflict' };
        return { status: 'replayed', topic: this.getTopic(String(existing.topicId))! };
      }

      const topicId = randomUUID();
      this.database.prepare('INSERT INTO topics (id) VALUES (?)').run(topicId);
      this.database.prepare(`
        INSERT INTO captures (id, topic_id, text, created_at, request_id, is_original)
        VALUES (?, ?, ?, ?, ?, 1)
      `).run(randomUUID(), topicId, text, createdAt, requestId);
      return { status: 'created', topic: this.getTopic(topicId)! };
    });
  }

  getTopic(id: string): Topic | null {
    const topic = this.database.prepare(`
      SELECT id, title, (
        SELECT MAX(visited_at) FROM topic_revisits WHERE topic_id = topics.id
      ) AS lastRevisitedAt
      FROM topics WHERE id = ?
    `).get(id) as Omit<Topic, 'captures'> | undefined;
    if (!topic) return null;

    const captures = this.database.prepare(`
      SELECT id, text, created_at AS createdAt
      FROM captures WHERE topic_id = ? ORDER BY created_at, rowid
    `).all(id) as unknown as Capture[];
    return { ...topic, captures };
  }

  getLibrary(): Library {
    const captures = this.database.prepare(`
      SELECT topic_id AS topicId, topics.title, captures.text AS preview, created_at AS createdAt
      FROM captures JOIN topics ON topics.id = captures.topic_id
      WHERE is_original = 1 ORDER BY created_at DESC, captures.rowid DESC
    `).all() as unknown as CapturePreview[];
    return { captures };
  }

  recordTopicRevisit(topicId: string, visitedAt: string): boolean {
    const result = this.database.prepare(`
      INSERT INTO topic_revisits (topic_id, visited_at)
      SELECT id, ? FROM topics WHERE id = ?
    `).run(visitedAt, topicId);
    return result.changes > 0;
  }

  close(): void {
    this.database.close();
  }

  private transaction<T>(write: () => T): T {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const result = write();
      this.database.exec('COMMIT');
      return result;
    } catch (error) {
      if (this.database.isTransaction) this.database.exec('ROLLBACK');
      throw error;
    }
  }
}
