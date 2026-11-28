import type { DatabaseSync } from 'node:sqlite';
import type { Focus, UnfinishedWorkGroup } from '../domain/focus.ts';

interface FocusRow {
  topicId: string;
  title: string;
  active: 0 | 1;
  taskId: string | null;
  taskText: string | null;
}

export class FocusStore {
  private readonly database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.database = database;
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS active_topic (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        topic_id TEXT NOT NULL REFERENCES topics(id)
      ) STRICT;
    `);
  }

  getActiveTopicId(): string | null {
    const active = this.database.prepare('SELECT topic_id AS id FROM active_topic WHERE singleton = 1').get();
    return active ? String(active.id) : null;
  }

  chooseTopic(id: string): boolean {
    const result = this.database.prepare(`
      INSERT INTO active_topic (singleton, topic_id)
      SELECT 1, id FROM topics WHERE id = ? AND archived_at IS NULL
      ON CONFLICT (singleton) DO UPDATE SET topic_id = excluded.topic_id
    `).run(id);
    return result.changes > 0;
  }

  clearTopic(id: string): void {
    this.database.prepare('DELETE FROM active_topic WHERE singleton = 1 AND topic_id = ?').run(id);
  }

  getFocus(): Focus {
    const rows = this.database.prepare(`
      SELECT topics.id AS topicId, COALESCE(topics.title, captures.text, 'Topic') AS title,
        active_topic.singleton IS NOT NULL AS active, tasks.id AS taskId, tasks.text AS taskText
      FROM topics
      LEFT JOIN active_topic ON active_topic.topic_id = topics.id
      LEFT JOIN captures ON captures.topic_id = topics.id AND captures.is_original = 1
      LEFT JOIN tasks ON tasks.topic_id = topics.id AND tasks.completed_at IS NULL
      WHERE topics.archived_at IS NULL AND (active_topic.singleton IS NOT NULL OR tasks.id IS NOT NULL)
      ORDER BY topics.rowid DESC, tasks.created_at, tasks.rowid
    `).all() as unknown as FocusRow[];
    const groups = new Map<string, UnfinishedWorkGroup>();
    let activeTopicId: string | null = null;
    for (const { topicId, title, active, taskId, taskText } of rows) {
      let group = groups.get(topicId);
      if (!group) {
        group = { topic: { id: topicId, title }, tasks: [] };
        groups.set(topicId, group);
      }
      if (active) activeTopicId = topicId;
      if (taskId !== null && taskText !== null) group.tasks.push({ id: taskId, text: taskText });
    }

    const activeGroup = activeTopicId === null ? undefined : groups.get(activeTopicId);
    const activeTopic = activeGroup
      ? { ...activeGroup.topic, nextTask: activeGroup.tasks.shift() ?? null }
      : null;
    return { activeTopic, unfinishedWork: [...groups.values()].filter(group => group.tasks.length > 0) };
  }
}
