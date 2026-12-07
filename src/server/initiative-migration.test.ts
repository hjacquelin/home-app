import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { WorkflowStore } from './workflow-store.ts';

test('upgrades multiple Capture origins to the same Topic without changing Initiative identities', () => {
  const directory = mkdtempSync(join(tmpdir(), 'home-origin-upgrade-'));
  const path = join(directory, 'home.sqlite');
  const now = '2026-01-01T00:00:00.000Z';
  let store = new WorkflowStore(path);
  try {
    const source = store.saveCapture('First', 'first-request', now);
    if (source.status !== 'created') throw new Error('Expected Topic');
    const topicId = source.topic.id;
    store.saveRelatedCapture(topicId, 'Second', 'second-request', now);
    const captures = store.getTopic(topicId)!.captures;
    store.close();
    const db = new DatabaseSync(path);
    db.exec(`DROP TABLE initiatives;
      CREATE TABLE initiatives (topic_id TEXT PRIMARY KEY, source_capture_id TEXT UNIQUE, summary TEXT NOT NULL,
        created_at TEXT NOT NULL, spec_reference TEXT, spec_linked_at TEXT, spec_linked_at_creation INTEGER NOT NULL,
        spec_approved_at TEXT) STRICT;
      INSERT INTO topics (id, title) VALUES ('initiative-one', 'One'), ('initiative-two', 'Two');`);
    const insert = db.prepare('INSERT INTO initiatives VALUES (?, ?, ?, ?, NULL, NULL, 0, NULL)');
    insert.run('initiative-one', captures[0].id, 'One summary', now);
    insert.run('initiative-two', captures[1].id, 'Two summary', now);
    db.close();
    store = new WorkflowStore(path);
    expect(store.getTopic('initiative-one')?.initiative?.sourceTopicId).toBe(topicId);
    expect(store.getTopic('initiative-two')?.initiative?.sourceTopicId).toBe(topicId);
    expect(store.getTopic(topicId)?.thread).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'initiative-linked', initiativeTopicId: 'initiative-one' }),
      expect.objectContaining({ kind: 'initiative-linked', initiativeTopicId: 'initiative-two' }),
    ]));
  } finally {
    store.close();
    rmSync(directory, { recursive: true });
  }
});
