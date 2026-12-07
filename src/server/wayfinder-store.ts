import { immediateTransaction } from './sqlite-transaction.ts';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { sessionLinks } from '../domain/ai.ts';
import type { WayfinderMap, WayfinderRun } from '../domain/wayfinder.ts';
import type { Capture, Topic } from '../domain/workflow.ts';
import { topicContext } from './topic-context.ts';
import type { LaunchIntent, WorkspaceIntent } from './paseo-adapter.ts';
import type { TrackerCheckout, trackerMap } from './wayfinder-tracker.ts';

const runColumns = `
        id TEXT PRIMARY KEY,
        topic_id TEXT NOT NULL REFERENCES topics(id),
        capture_id TEXT REFERENCES captures(id),
        intent TEXT NOT NULL,
        host_id TEXT,
        model TEXT,
        confirmed INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'starting',
        map_path TEXT,
        map_identity TEXT,
        map_title TEXT,
        map_created_at TEXT,
        tracker_root TEXT NOT NULL,
        tracker_identity TEXT NOT NULL,
        workspace_established INTEGER NOT NULL DEFAULT 0
`;

type MapReference = NonNullable<ReturnType<typeof trackerMap>>;
interface Run {
  id: string;
  topicId: string;
  sourceCaptureId: string | null;
  context: string;
  checkout: TrackerCheckout;
  workspace: WorkspaceIntent;
  agentId: string;
  hostId: string | null;
  model: string | null;
  resultPath: string | null;
  confirmed: boolean;
  status: WayfinderRun['status'];
  map: { path: string; identity: string; heading: string; createdAt: string } | null;
}

export class WayfinderStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`
      CREATE TABLE IF NOT EXISTS wayfinder_runs (${runColumns}) STRICT;
      CREATE UNIQUE INDEX IF NOT EXISTS wayfinder_one_active_capture ON wayfinder_runs(capture_id)
        WHERE status NOT IN ('completed', 'no-map');
      CREATE UNIQUE INDEX IF NOT EXISTS wayfinder_one_map_per_capture ON wayfinder_runs(capture_id, tracker_root, tracker_identity, map_path);
      CREATE TABLE IF NOT EXISTS wayfinder_successful_turns (
        run_id TEXT NOT NULL REFERENCES wayfinder_runs(id),
        turn_id TEXT NOT NULL,
        PRIMARY KEY (run_id, turn_id)
      ) STRICT;
    `);
    if (db.prepare("SELECT [notnull] AS required FROM pragma_table_info('wayfinder_runs') WHERE name = 'capture_id'").get()?.required === 1) {
      const workspace = db.prepare("SELECT 1 FROM pragma_table_info('wayfinder_runs') WHERE name = 'workspace_established'").get() ? 'workspace_established' : '0';
      db.exec(`PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE;
        CREATE TABLE wayfinder_runs_new (${runColumns}) STRICT;
        INSERT INTO wayfinder_runs_new SELECT id, topic_id, capture_id, intent, host_id, model, confirmed, status, map_path, map_identity, map_title, map_created_at, tracker_root, tracker_identity, ${workspace} FROM wayfinder_runs;
        DROP TABLE wayfinder_runs; ALTER TABLE wayfinder_runs_new RENAME TO wayfinder_runs;
        CREATE UNIQUE INDEX wayfinder_one_active_capture ON wayfinder_runs(capture_id) WHERE status NOT IN ('completed', 'no-map');
        CREATE UNIQUE INDEX wayfinder_one_map_per_capture ON wayfinder_runs(capture_id, tracker_root, tracker_identity, map_path);
        COMMIT; PRAGMA foreign_keys = ON;`);
    }
    immediateTransaction(db, () => {
      if (!db.prepare("SELECT 1 FROM pragma_table_info('wayfinder_runs') WHERE name = 'workspace_established'").get()) {
        db.exec('ALTER TABLE wayfinder_runs ADD COLUMN workspace_established INTEGER NOT NULL DEFAULT 0');
      }
    });
  }

  deleteTopicRuns(topicId: string): void {
    this.db.prepare(`
      DELETE FROM wayfinder_successful_turns WHERE run_id IN (SELECT id FROM wayfinder_runs WHERE topic_id = ?)
    `).run(topicId);
    this.db.prepare('DELETE FROM wayfinder_runs WHERE topic_id = ?').run(topicId);
  }

  begin(id: string, topicId: string, topic: Topic, checkout: TrackerCheckout, directory?: string, model?: string, workspace?: WorkspaceIntent, capture?: Capture) {
    const intent = {
      context: JSON.stringify(capture ? { capture } : { topic: topicContext(topic) }),
      workspace: workspace ?? {
        topicId: 'wayfinder:' + id, workspaceId: 'wks_' + randomBytes(8).toString('hex'),
        repository: checkout.root, projectId: null, title: 'Wayfinder exploration',
      },
      agentId: randomUUID(),
      resultPath: directory ? join(directory, id + '.json') : null,
    };
    this.db.prepare(`
      INSERT INTO wayfinder_runs (id, topic_id, capture_id, intent, tracker_root, tracker_identity, model)
      SELECT ?, ?, ?, ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM wayfinder_runs WHERE topic_id = ? AND capture_id IS NULL
        AND status NOT IN ('completed', 'no-map') AND ? IS NULL)
      ON CONFLICT DO NOTHING
    `).run(id, topicId, capture?.id ?? null, JSON.stringify(intent), checkout.root, checkout.identity, model ?? null, topicId, capture?.id ?? null);
    return this.run(id) ?? this.activeRun(topicId, capture);
  }

  private activeRun(topicId: string, capture?: Capture) {
    return capture
      ? this.read("capture_id = ? AND status NOT IN ('completed', 'no-map')", capture.id)[0]
      : this.read("topic_id = ? AND capture_id IS NULL AND status NOT IN ('completed', 'no-map')", topicId)[0];
  }

  private read(where: string, ...args: string[]): Run[] {
    return this.db.prepare('SELECT * FROM wayfinder_runs WHERE ' + where + ' ORDER BY rowid')
      .all(...args).map(row => ({
        ...JSON.parse(String(row.intent)),
        id: row.id, topicId: row.topic_id, sourceCaptureId: row.capture_id,
        hostId: row.host_id, model: row.model, confirmed: row.confirmed === 1, status: row.status,
        checkout: { root: row.tracker_root, identity: row.tracker_identity },
        map: row.map_path ? {
          path: row.map_path, identity: row.map_identity, heading: row.map_title, createdAt: row.map_created_at,
        } : null,
      }));
  }

  run(id: string): Run | undefined {
    return this.read('id = ?', id)[0];
  }

  pending(): Run[] {
    return this.read("status NOT IN ('completed', 'no-map')");
  }

  thread(topicId: string): WayfinderMap[] {
    return this.read('topic_id = ? AND map_path IS NOT NULL', topicId).map(run => ({
      id: run.id, kind: 'wayfinder-map', sourceCaptureId: run.sourceCaptureId,
      createdAt: run.map!.createdAt, text: run.map!.heading,
    }));
  }

  sessions(topicId: string): WayfinderRun[] {
    return this.read('topic_id = ?', topicId).map(run => ({
      id: run.id, sourceCaptureId: run.sourceCaptureId, status: run.status,
      session: run.confirmed && run.hostId ? sessionLinks(run.hostId, run.agentId) : null,
    }));
  }

  bind(run: Run, hostId: string, model: string): LaunchIntent {
    this.db.prepare('UPDATE wayfinder_runs SET host_id = coalesce(host_id, ?), model = coalesce(model, ?) WHERE id = ?')
      .run(hostId, model, run.id);
    const saved = this.run(run.id)!;
    if (saved.hostId !== hostId) throw new Error('The run belongs to another Paseo host.');
    return {
      id: saved.id, topicId: saved.topicId, taskId: saved.sourceCaptureId ?? saved.topicId, task: 'Wayfinder exploration',
      context: saved.context, workspaceId: saved.workspace.workspaceId, purpose: 'wayfinder',
      resultPath: saved.resultPath, agentId: saved.agentId, hostId, model: saved.model!,
    };
  }

  establishWorkspace(id: string) {
    this.db.prepare('UPDATE wayfinder_runs SET workspace_established = 1 WHERE id = ?').run(id);
  }

  confirm(id: string) {
    this.db.prepare('UPDATE wayfinder_runs SET confirmed = 1 WHERE id = ?').run(id);
  }

  status(id: string, status: WayfinderRun['status']) {
    this.db.prepare(`
      UPDATE wayfinder_runs SET status = ? WHERE id = ? AND status NOT IN ('completed', 'no-map')
        AND NOT (status = 'reference-unavailable' AND ? = 'awaiting-reply')
    `).run(status, id, status);
  }

  recordSuccess(id: string, turnId: string) {
    this.db.prepare('INSERT OR IGNORE INTO wayfinder_successful_turns VALUES (?, ?)').run(id, turnId);
  }

  forgetSuccess(id: string, turnId: string) {
    this.db.prepare('DELETE FROM wayfinder_successful_turns WHERE run_id = ? AND turn_id = ?').run(id, turnId);
  }

  successfulTurns(id: string): string[] {
    return this.db.prepare('SELECT turn_id FROM wayfinder_successful_turns WHERE run_id = ?')
      .all(id).map(row => String(row.turn_id));
  }

  saveMap(run: Run, checkout: TrackerCheckout, map: MapReference, at: string, relink = false): boolean {
    const changed = this.db.prepare(`
      UPDATE OR IGNORE wayfinder_runs
      SET status = 'completed', tracker_root = ?, tracker_identity = ?, map_path = ?, map_identity = ?,
        map_title = ?, map_created_at = coalesce(map_created_at, ?)
      WHERE id = ? AND ((? = 1 AND map_path IS ?) OR (? = 0 AND status NOT IN ('completed', 'no-map')))
        AND NOT EXISTS (SELECT 1 FROM wayfinder_runs other WHERE other.id != ? AND other.topic_id = ?
          AND other.capture_id IS ? AND other.tracker_root = ? AND other.tracker_identity = ? AND other.map_path = ?)
    `).run(checkout.root, checkout.identity, map.path, map.identity, map.heading, at,
      run.id, Number(relink), run.map?.path ?? null, Number(relink), run.id, run.topicId, run.sourceCaptureId, checkout.root, checkout.identity, map.path).changes;
    if (!changed && !relink) {
      const existing = this.db.prepare(`
        SELECT id FROM wayfinder_runs WHERE topic_id = ? AND capture_id IS ? AND tracker_root = ? AND tracker_identity = ? AND map_path = ?
      `).get(run.topicId, run.sourceCaptureId, checkout.root, checkout.identity, map.path);
      if (existing && existing.id !== run.id) this.status(run.id, 'completed');
      return Boolean(existing);
    }
    return Boolean(changed);
  }
}
