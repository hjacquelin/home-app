import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

interface ReminderClaim {
  activityKey: string;
  subscriptionId: string;
  endpoint: string;
}

export class ReminderStore {
  private readonly database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.database = database;
    database.exec(`
      CREATE TABLE IF NOT EXISTS reminder_subscription (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        id TEXT NOT NULL,
        endpoint TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS reminder_dispatch (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        activity_key TEXT NOT NULL,
        retry_at INTEGER
      ) STRICT;
    `);
  }

  isEnabled(): boolean {
    return !!this.database.prepare('SELECT 1 FROM reminder_subscription').get();
  }

  enable(endpoint: string): void {
    this.database.prepare(`
      INSERT INTO reminder_subscription (singleton, id, endpoint) VALUES (1, ?, ?)
      ON CONFLICT (singleton) DO UPDATE SET id = excluded.id, endpoint = excluded.endpoint
      WHERE reminder_subscription.endpoint <> excluded.endpoint
    `).run(randomUUID(), endpoint);
  }

  disable(): void {
    this.database.prepare('DELETE FROM reminder_subscription').run();
  }

  expire(subscriptionId: string): void {
    this.database.prepare('DELETE FROM reminder_subscription WHERE id = ?').run(subscriptionId);
  }

  claim(dueBy: string, now: number): ReminderClaim | undefined {
    // The row IDs distinguish new activity even when two events share a timestamp.
    return this.database.prepare(`
      WITH activity AS (
        SELECT COALESCE((SELECT MAX(rowid) FROM captures), 0) || '/' ||
               COALESCE((SELECT MAX(rowid) FROM topic_revisits), 0) AS activity_key,
               (SELECT MAX(occurred_at) FROM (
                 SELECT MAX(created_at) AS occurred_at FROM captures
                 UNION ALL SELECT MAX(visited_at) FROM topic_revisits
               )) AS last_at
      )
      INSERT INTO reminder_dispatch (singleton, activity_key)
      SELECT 1, activity_key FROM activity
      WHERE last_at <= ? AND EXISTS (SELECT 1 FROM reminder_subscription)
      ON CONFLICT (singleton) DO UPDATE SET activity_key = excluded.activity_key, retry_at = NULL
      WHERE reminder_dispatch.activity_key <> excluded.activity_key OR reminder_dispatch.retry_at <= ?
      RETURNING activity_key AS activityKey,
                (SELECT id FROM reminder_subscription) AS subscriptionId,
                (SELECT endpoint FROM reminder_subscription) AS endpoint
    `).get(dueBy, now) as ReminderClaim | undefined;
  }

  retry(activityKey: string, at: number): void {
    this.database.prepare('UPDATE reminder_dispatch SET retry_at = ? WHERE activity_key = ?').run(at, activityKey);
  }
}
