import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { CapturePreview, Initiative, InitiativeEvent } from '../domain/workflow.ts';

import { immediateTransaction } from './sqlite-transaction.ts';

interface InitiativeRow {
  id: string;
  title: string;
  summary: string;
  createdAt: string;
  sourceTopicId: string | null;
  sourceCaptureId: string | null;
  specReference: string | null;
  specLinkedAt: string | null;
  specLinkedAtCreation: number;
  specApprovedAt: string | null;
}

const selectInitiative = `
  SELECT initiatives.topic_id AS id, topics.title, initiatives.summary, initiatives.created_at AS createdAt,
    captures.topic_id AS sourceTopicId, captures.id AS sourceCaptureId, spec_reference AS specReference,
    spec_linked_at AS specLinkedAt, spec_linked_at_creation AS specLinkedAtCreation, spec_approved_at AS specApprovedAt
  FROM initiatives JOIN topics ON topics.id = initiatives.topic_id
  LEFT JOIN captures ON captures.id = initiatives.source_capture_id
`;

export class InitiativeStore {
  private readonly database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.database = database;
    const createTable = `
      CREATE TABLE initiatives (
        topic_id TEXT PRIMARY KEY REFERENCES topics(id),
        source_capture_id TEXT UNIQUE REFERENCES captures(id) ON DELETE SET NULL,
        summary TEXT NOT NULL,
        created_at TEXT NOT NULL,
        spec_reference TEXT,
        spec_linked_at TEXT,
        spec_linked_at_creation INTEGER NOT NULL CHECK (spec_linked_at_creation IN (0, 1)),
        spec_approved_at TEXT,
        CHECK ((spec_reference IS NULL) = (spec_linked_at IS NULL)),
        CHECK (spec_approved_at IS NULL OR spec_reference IS NOT NULL)
      ) STRICT;
    `;
    immediateTransaction(database, () => {
      const source = database.prepare("SELECT [notnull] FROM pragma_table_info('initiatives') WHERE name = 'source_capture_id'").get();
      if (!source) database.exec(createTable);
      else if (source.notnull) database.exec(`
        ALTER TABLE initiatives RENAME TO initiatives_before_topic_deletion;
        ${createTable}
        INSERT INTO initiatives SELECT * FROM initiatives_before_topic_deletion ORDER BY rowid;
        DROP TABLE initiatives_before_topic_deletion;
      `);
    });
  }

  start(topicId: string, captureId: string, title: string, summary: string, specReference: string | null, now: string) {
    const source = this.database.prepare('SELECT id FROM captures WHERE id = ? AND topic_id = ?').get(captureId, topicId);
    if (!source) return null;
    const existing = this.database.prepare('SELECT topic_id AS id FROM initiatives WHERE source_capture_id = ?').get(captureId);
    if (existing) return { id: String(existing.id), created: false };

    const id = randomUUID();
    this.database.prepare('INSERT INTO topics (id, title) VALUES (?, ?)').run(id, title);
    this.database.prepare(`
      INSERT INTO initiatives (topic_id, source_capture_id, summary, created_at, spec_reference, spec_linked_at, spec_linked_at_creation)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, captureId, summary, now, specReference, specReference ? now : null, Number(!!specReference));
    return { id, created: true };
  }

  get(topicId: string): Initiative | null {
    const row = this.getRow(topicId);
    if (!row) return null;
    const { sourceTopicId, sourceCaptureId, summary, createdAt, specReference, specApprovedAt } = row;
    return {
      sourceTopicId, sourceCaptureId, summary, createdAt,
      spec: specReference ? { reference: specReference, approvedAt: specApprovedAt } : null,
    };
  }

  linkSpec(topicId: string, reference: string, now: string) {
    const initiative = this.getRow(topicId);
    if (!initiative) return 'missing';
    if (initiative.specReference) return initiative.specReference === reference ? 'saved' : 'conflict';
    this.database.prepare(`
      UPDATE initiatives SET spec_reference = ?, spec_linked_at = ? WHERE topic_id = ?
    `).run(reference, now, topicId);
    return 'saved';
  }

  approveSpec(topicId: string, now: string) {
    const initiative = this.getRow(topicId);
    if (!initiative) return 'missing';
    if (!initiative.specReference) return 'conflict';
    this.database.prepare(`
      UPDATE initiatives SET spec_approved_at = ? WHERE topic_id = ? AND spec_approved_at IS NULL
    `).run(now, topicId);
    return 'saved';
  }

  entries(topicId: string): InitiativeEvent[] {
    const linked = this.database.prepare(`${selectInitiative} WHERE captures.topic_id = ? ORDER BY initiatives.rowid`)
      .all(topicId) as unknown as InitiativeRow[];
    const events = linked.map(row => this.event(row, 'initiative-linked', row.title, row.createdAt, null));
    const own = this.getRow(topicId);
    if (own) {
      const linkedAtCreation = own.specLinkedAtCreation === 1;
      events.unshift(this.event(own, 'initiative-started', own.summary, own.createdAt, linkedAtCreation ? own.specReference : null));
      if (own.specLinkedAt && own.specReference && !linkedAtCreation) {
        events.push(this.event(own, 'spec-linked', own.specReference, own.specLinkedAt, own.specReference));
      }
    }
    return events;
  }

  previews(): CapturePreview[] {
    return this.database.prepare(`
      SELECT topic_id AS topicId, title, summary AS preview, created_at AS createdAt
      FROM initiatives JOIN topics ON topics.id = initiatives.topic_id
      WHERE topics.archived_at IS NULL
      ORDER BY created_at DESC, initiatives.rowid DESC
    `).all() as unknown as CapturePreview[];
  }

  private getRow(topicId: string) {
    return this.database.prepare(`${selectInitiative} WHERE initiatives.topic_id = ?`).get(topicId) as InitiativeRow | undefined;
  }

  private event(row: InitiativeRow, kind: InitiativeEvent['kind'], text: string, createdAt: string,
    specReference: string | null): InitiativeEvent {
    return {
      id: `${kind}-${row.id}`, kind, text, createdAt, initiativeTopicId: row.id,
      sourceTopicId: row.sourceTopicId, sourceCaptureId: row.sourceCaptureId, specReference,
    };
  }
}
