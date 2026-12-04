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
    initiatives.source_topic_id AS sourceTopicId, NULL AS sourceCaptureId, spec_reference AS specReference,
    spec_linked_at AS specLinkedAt, spec_linked_at_creation AS specLinkedAtCreation, spec_approved_at AS specApprovedAt
  FROM initiatives JOIN topics ON topics.id = initiatives.topic_id
`;

export class InitiativeStore {
  private readonly database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.database = database;
    const createTable = `
      CREATE TABLE initiatives (
        topic_id TEXT PRIMARY KEY REFERENCES topics(id),
        source_topic_id TEXT REFERENCES topics(id) ON DELETE SET NULL,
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
      const columns = database.prepare("PRAGMA table_info('initiatives')").all();
      if (!columns.length) database.exec(createTable);
      else if (columns.some(column => column.name === 'source_capture_id')) database.exec(`
        ALTER TABLE initiatives RENAME TO initiatives_before_topic_origin;
        ${createTable}
        INSERT INTO initiatives (topic_id, source_topic_id, summary, created_at, spec_reference, spec_linked_at, spec_linked_at_creation, spec_approved_at)
        SELECT i.topic_id, c.topic_id, i.summary, i.created_at, i.spec_reference, i.spec_linked_at, i.spec_linked_at_creation, i.spec_approved_at
        FROM initiatives_before_topic_origin i LEFT JOIN captures c ON c.id = i.source_capture_id ORDER BY i.rowid;
        DROP TABLE initiatives_before_topic_origin;
      `);
    });
  }

  start(topicId: string, title: string, summary: string, specReference: string | null, now: string) {
    if (!this.database.prepare('SELECT id FROM topics WHERE id = ? AND archived_at IS NULL').get(topicId)) return null;
    const id = randomUUID();
    this.database.prepare('INSERT INTO topics (id, title) VALUES (?, ?)').run(id, title);
    this.database.prepare(`
      INSERT INTO initiatives (topic_id, source_topic_id, summary, created_at, spec_reference, spec_linked_at, spec_linked_at_creation)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, topicId, summary, now, specReference, specReference ? now : null, Number(!!specReference));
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
    const linked = this.database.prepare(`${selectInitiative} WHERE initiatives.source_topic_id = ? ORDER BY initiatives.rowid`)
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
