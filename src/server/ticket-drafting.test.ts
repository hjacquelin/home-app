import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createPaseoClient, type PaseoAgentHandle, type PaseoClient } from '@getpaseo/client';
import type { FastifyInstance } from 'fastify';
import { expect, test, vi } from 'vitest';
import { createApp } from './app.ts';
import { FakePaseo } from './fake-paseo.ts';
import type { LaunchIntent } from './paseo-adapter.ts';
import { PaseoSdk } from './paseo-sdk.ts';
import { PaseoTranscript } from './paseo-transcript.ts';

vi.mock('@getpaseo/client', () => ({ createPaseoClient: vi.fn() }));

test('Paseo transcript distinguishes a submitted approval from provider and assistant text', async () => {
  const text = 'Approve tickets ' + 'a'.repeat(64);
  const agent = {
    id: 'agent',
    timeline: { refetch: async () => ({
      agentId: 'agent', agent: { workspaceId: 'workspace' }, epoch: 1,
      entries: [
        { turnId: 'proposal', seqEnd: 1, item: { type: 'assistant_message', text } },
        { turnId: 'echo', seqEnd: 2, item: { type: 'user_message', text, messageId: 'provider' } },
        { turnId: 'approval', seqEnd: 3, item: { type: 'user_message', text, messageId: 'submitted', clientMessageId: 'submitted' } },
        { turnId: 'approval', seqEnd: 4, item: { type: 'assistant_message', text: 'Acknowledged.' }, turnMetrics: [{ type: 'model' }] },
        { turnId: 'canceled', seqEnd: 5, item: { type: 'user_message', text, messageId: 'canceled', clientMessageId: 'canceled' } },
      ],
    }) },
  } as unknown as PaseoAgentHandle;
  const transcript = new PaseoTranscript(agent, 'workspace');
  const messages = await transcript.finalMessages(new Set(['approval', 'echo', 'proposal']), true);
  expect([...messages.keys()]).toEqual(['proposal', 'approval']);
  expect(messages.get('proposal')?.user).toBeUndefined();
  expect(messages.get('approval')?.user?.text).toBe(text);
  const recovered = await transcript.finalMessages(new Set(), true, new Set());
  expect([...recovered.keys()]).toEqual(['approval']);
  expect(recovered.get('approval')?.user?.text).toBe(text);
  expect((await transcript.finalMessages(new Set(), true, new Set(['approval']))).size).toBe(0);
});

test.each([true, false])('drafts approved tickets and archives only established workspaces on deletion (regular workspace: %s)', async regularWorkspace => {
  const repository = mkdtempSync(join(tmpdir(), 'home-ticket-test-'));
  const normalPaseo = new FakePaseo();
  let hostChecks = 0;
  let observed = Promise.withResolvers<void>();
  const paseo = new class extends FakePaseo {
    override async hostId() {
      hostChecks++;
      return 'isolated-host';
    }
    override async observe(...args: Parameters<FakePaseo['observe']>) {
      const unsubscribe = await super.observe(...args);
      observed.resolve();
      return unsubscribe;
    }
  }();
  const databasePath = join(repository, 'home.sqlite');
  const dedicated = join(repository, 'dedicated');
  mkdirSync(join(dedicated, 'docs', 'agents'), { recursive: true });
  const trackerInstructions = join(dedicated, 'docs/agents/issue-tracker.md');
  const trackerMarkdown = '# Issue tracker: Local Markdown\n\n.scratch/<feature-slug>/issues/<NN>-<slug>.md';
  writeFileSync(trackerInstructions, trackerMarkdown);
  const ai = { paseo: normalPaseo, repository, resultDirectory: join(repository, 'results'),
    draftHost: { paseo, browser: { hostId: 'isolated-host', origin: 'http://127.0.0.1:6768' },
      projects: { [dedicated]: { repository: '/draft/gate', projectId: 'isolated-gate-project' } } },
    initiativeProjects: {} as Record<string, { repository: string; projectId: string }> };
  let app = createApp({ databasePath, ai });
  try {
    const capture = (await app.inject({
      method: 'POST', url: '/api/captures', payload: { text: 'Fix the gate', requestId: randomUUID() },
    })).json();
    const initiative = (await app.inject({
      method: 'POST', url: `/api/topics/${capture.id}/initiative`,
      payload: { title: 'Repair the gate', summary: 'Keep the gate usable', specReference: 'https://example.com/spec' },
    })).json();
    ai.initiativeProjects[initiative.id] = { repository: dedicated, projectId: 'gate-project' };
    const base = '/api/topics/' + initiative.id;
    const run = () => app.inject({ method: 'POST', url: base + '/ticket-drafting/runs' });
    const unapproved = await run();
    expect(unapproved.statusCode).toBe(409);
    expect(unapproved.json()).toEqual({ message: 'Approve the linked Spec before drafting tickets.' });
    expect(hostChecks).toBe(0);
    expect((await app.inject({ method: 'POST', url: base + '/spec/approve' })).statusCode).toBe(200);
    expect(paseo.launches).toHaveLength(0);
    expect((await run()).statusCode).toBe(202);
    expect(paseo.launches).toHaveLength(1);
    expect(paseo.launches[0]).toMatchObject({ ticketDraft: { specReference: 'https://example.com/spec' } });
    expect((await run()).statusCode).toBe(202);
    expect(paseo.launches).toHaveLength(1);
    expect(paseo.workspaces).toMatchObject([{ repository: '/draft/gate', projectId: 'isolated-gate-project' }]);
    expect(normalPaseo.launches).toHaveLength(0);
    const launch = paseo.launches[0];
    const finish = (turnId: string, result: object, userMessage?: string) => paseo.emit(launch.agentId, {
      status: 'turn-ended', agentId: launch.agentId, turnId, outcome: 'completed',
      finalMessage: '\n\n---\n\n' + JSON.stringify({ version: 1, runId: launch.id, agentId: launch.agentId, ...result }), userMessage,
    });
    finish('proposal', { kind: 'report', reportMarkdown: 'Please approve the proposal.' });
    expect((await app.inject('/api/reports/pending')).json()).toEqual([]);

    const folder = '.scratch/implementation-' + launch.id + '/issues';
    const reference = folder + '/01-repair.md';
    const markdown = '# Repair the gate\n\nStatus: ready-for-agent\n\nBlocked by: None\n';
    finish('forged', { kind: 'published_tickets', reportMarkdown: 'Approved.', tickets: [reference] });
    expect((await app.inject('/api/reports/pending')).json()).toEqual([]);
    const proposalUrl = base + '/ticket-drafting/proposal';
    const approve = (body: string) => 'Approve tickets ' + createHash('sha256')
      .update(JSON.stringify([['01-repair.md', body]])).digest('hex');

    const tickets = [{ number: '01', slug: 'repair', markdown }];
    const oversized = JSON.stringify({ version: 1, runId: launch.id, agentId: launch.agentId,
      kind: 'ticket_proposal', tickets }).padStart(128_001);
    paseo.emit(launch.agentId, {
      status: 'turn-ended', agentId: launch.agentId, turnId: 'oversized', outcome: 'completed',
      finalMessage: oversized,
    });
    finish('approve-oversized', { kind: 'acknowledgment' }, approve(markdown));
    expect((await app.inject('/api/reports/pending')).json()).toEqual([]);
    expect(existsSync(join(dedicated, reference))).toBe(false);
    for (const invalid of [
      [{ number: '01', slug: 'repair', markdown: markdown.replace('ready-for-agent', 'ready-for-human') }],
      [{ number: '01', slug: 'repair', markdown: markdown.replace('Blocked by: None', 'Blocked by: 02') }],
      [{ number: '01', slug: '../repair', markdown }],
      [{ slug: 'repair', markdown, number: 2 }],
    ]) {
      finish(randomUUID(), { kind: 'ticket_proposal', tickets: invalid });
      finish(randomUUID(), { kind: 'report' }, approve(invalid[0].markdown));
      expect(existsSync(join(dedicated, reference))).toBe(false);
    }
    finish('first', { kind: 'ticket_proposal', tickets });
    const revised = markdown + '\nUse brass.';
    finish('second', { kind: 'ticket_proposal', tickets: [{ ...tickets[0], markdown: revised }] });
    finish('stale', { kind: 'report' }, approve(markdown));
    finish('assistant-only', { kind: 'approval', text: approve(revised) });
    finish('bad-command', { kind: 'ticket_proposal', tickets, approvalCommand: approve(revised) });
    expect((await app.inject({ method: 'POST', url: proposalUrl, payload: { revision: approve(revised) } })).statusCode).toBe(404);
    expect(existsSync(join(dedicated, reference))).toBe(false);

    await app.close();
    finish('approved', { kind: 'acknowledgment' }, approve(revised));
    writeFileSync(trackerInstructions, '# Temporarily unavailable');
    observed = Promise.withResolvers<void>();
    app = createApp({ databasePath, ai });
    await app.ready();
    await observed.promise;
    const database = new DatabaseSync(databasePath, { readOnly: true });
    try {
      expect(database.prepare('SELECT approval_turn_id FROM ticket_proposals WHERE run_id = ?')
        .get(launch.id)?.approval_turn_id).toBe('approved');
    } finally {
      database.close();
    }
    expect(existsSync(join(dedicated, reference))).toBe(false);
    await app.close();
    writeFileSync(trackerInstructions, trackerMarkdown);
    app = createApp({ databasePath, ai });
    const reopened = (await app.inject(base)).json();
    const report = reopened.thread.find((entry: { kind: string }) => entry.kind === 'report');
    expect(report).toMatchObject({ session: {
      nativeUrl: 'paseo://h/isolated-host/agent/' + launch.agentId,
      browserUrl: 'http://127.0.0.1:6768/h/isolated-host/agent/' + launch.agentId,
    } });
    expect(report.tickets).toEqual([{ label: '01-repair.md', href: '/api/reports/' + launch.id + '/tickets/0' }]);
    expect((await app.inject(report.tickets[0].href)).body).toBe(revised);
    expect((await app.inject('/api/reports/pending')).json()).toHaveLength(1);
    if (regularWorkspace) {
      const task = (await app.inject({ method: 'POST', url: base + '/tasks',
        payload: { text: 'Inspect the gate', owner: 'ai', requestId: randomUUID() },
      })).json().thread.at(-1);
      expect((await app.inject({ method: 'POST', url: base + '/tasks/' + task.id + '/runs' })).statusCode).toBe(202);
      expect(normalPaseo.workspaces).toMatchObject([{ repository: dedicated, projectId: 'gate-project' }]);
      const { id, agentId, workspaceId } = normalPaseo.launches[0];
      expect(workspaceId).not.toBe(launch.workspaceId);
      normalPaseo.emit(agentId, {
        status: 'turn-ended', agentId, turnId: 'done', outcome: 'completed',
        finalMessage: JSON.stringify({ version: 1, runId: id, kind: 'report', reportMarkdown: 'The gate is level.' }),
      });
    }
    await app.inject({ method: 'POST', url: base + '/archive' });
    expect((await app.inject({ method: 'DELETE', url: base })).statusCode).toBe(204);
    await expect.poll(() => paseo.archivedWorkspaces).toEqual([launch.workspaceId]);
    expect(normalPaseo.archivedWorkspaces).toEqual(normalPaseo.launches.map(run => run.workspaceId));
    expect(existsSync(join(dedicated, reference))).toBe(true);
  } finally {
    await app.close();
    rmSync(repository, { recursive: true, force: true });
  }
});
test('Home fails closed when the Paseo adapter cannot isolate ticket drafts', async () => {
  const paseo = new class extends FakePaseo {
    override readonly supportsIsolatedTicketDrafts = false;
  }();
  const app = createApp({ databasePath: ':memory:', ai: { paseo, repository: 'C:/Home' } });
  try {
    const capture = (await app.inject({
      method: 'POST', url: '/api/captures', payload: { text: 'Fix the gate', requestId: randomUUID() },
    })).json();
    const initiative = (await app.inject({
      method: 'POST', url: `/api/topics/${capture.id}/initiative`,
      payload: { title: 'Repair the gate', summary: 'Keep it usable', specReference: 'https://example.com/spec' },
    })).json();
    const base = '/api/topics/' + initiative.id;
    expect((await app.inject({ method: 'POST', url: base + '/spec/approve' })).statusCode).toBe(200);
    const start = await app.inject({ method: 'POST', url: base + '/ticket-drafting/runs' });
    expect(start.statusCode).toBe(503);
    expect(start.json().message).toContain('cannot isolate ticket drafts from tracker writes');
    expect(paseo.launches).toHaveLength(0);
    expect(paseo.workspaces).toHaveLength(0);
  } finally {
    await app.close();
  }
});

function draftLifecycleFixture(draft: FakePaseo, persistent = false, mappedProject = true) {
  const repository = mkdtempSync(join(tmpdir(), 'home-draft-lifecycle-'));
  const tracker = join(repository, 'docs', 'agents');
  mkdirSync(tracker, { recursive: true });
  writeFileSync(join(tracker, 'issue-tracker.md'),
    '# Issue tracker: Local Markdown\n\n.scratch/<feature-slug>/issues/<NN>-<slug>.md');
  const open = () => createApp({ databasePath: persistent ? join(repository, 'home.sqlite') : ':memory:', ai: { paseo: new FakePaseo(), repository,
    draftHost: { paseo: draft, projects: mappedProject ? { [repository]: { repository: '/draft/gate' } } : {} },
  } });
  let app = open();
  return {
    get app() { return app; },
    repository,
    async restart() {
      await app.close();
      app = open();
      await app.ready();
    },
    async startInitiative() {
      const capture = (await app.inject({ method: 'POST', url: '/api/captures',
        payload: { text: 'Fix the gate', requestId: randomUUID() },
      })).json();
      const initiative = (await app.inject({
        method: 'POST', url: '/api/topics/' + capture.id + '/initiative',
        payload: { title: 'Repair the gate', summary: 'Keep the gate usable', specReference: 'https://example.com/spec' },
      })).json();
      const url = '/api/topics/' + initiative.id;
      expect((await app.inject({ method: 'POST', url: url + '/spec/approve' })).statusCode).toBe(200);
      return url;
    },
    async close() {
      await app.close();
      rmSync(repository, { recursive: true, force: true });
    },
  };
}

const repair = { number: '01', slug: 'repair', markdown: '# Repair the gate\n\nStatus: ready-for-agent\n\nBlocked by: None\n' };
const paint = { number: '02', slug: 'paint', markdown: '# Paint the gate\n\nStatus: ready-for-agent\n\nBlocked by: 01\n' };

// Approval turns are processed asynchronously (host verification, file writes), so a
// published report must be awaited with polling rather than read immediately after emit.
const published = async (app: FastifyInstance, url: string) => {
  await expect.poll(async () => (await app.inject(url)).statusCode, { timeout: 5_000 }).toBe(200);
  return app.inject(url);
};

function approvalFor(tickets: (typeof repair)[]) {
  const files = tickets.map(({ number, slug, markdown }) => [number + '-' + slug + '.md', markdown.replaceAll('\r\n', '\n')]);
  return 'Approve tickets ' + createHash('sha256').update(JSON.stringify(files)).digest('hex');
}

function draftConversation(draft: FakePaseo) {
  const { id, agentId } = draft.launches[0];
  return {
    reportUrl: '/api/reports/' + id,
    folder: '.scratch/implementation-' + id + '/issues',
    proposal: (tickets: (typeof repair)[]) => ({ version: 1, kind: 'ticket_proposal', runId: id, agentId, tickets }),
    turn(finalMessage: string | null, userMessage?: string, outcome: 'completed' | 'canceled' = 'completed') {
      draft.emit(agentId, { status: 'turn-ended', agentId, turnId: randomUUID(), outcome, finalMessage, userMessage });
    },
  };
}

function isolatedDraft() {
  return new class extends FakePaseo {
    host = 'isolated-host';
    checked = Promise.withResolvers<void>();
    override async hostId() {
      this.checked.resolve();
      return this.host;
    }
  }();
}

test.each([
  ['different run', { runId: 'another-run' }],
  ['different agent', { agentId: 'another-agent' }],
  ['unknown protocol version', { version: 2 }],
  ['non-proposal result', { kind: 'report' }],
  ['empty ticket list', { tickets: [] }],
  ['more than 99 tickets', { tickets: Array.from({ length: 100 }, (_, index) => ({
    ...repair, number: String(index + 1).padStart(2, '0'), slug: 'repair-' + (index + 1),
  })) }],
  ['duplicate slug', { tickets: [repair, { ...paint, slug: repair.slug }] }],
  ['skipped ticket number', { tickets: [{ ...repair, number: '02' }] }],
  ['overlong slug', { tickets: [{ ...repair, slug: 'a'.repeat(81) }] }],
  ['uppercase slug', { tickets: [{ ...repair, slug: 'Repair' }] }],
  ['empty slug component', { tickets: [{ ...repair, slug: 'gate--repair' }] }],
  ['path separator in slug', { tickets: [{ ...repair, slug: 'gate/repair' }] }],
  ['overlong ticket body', { tickets: [{ ...repair, markdown: repair.markdown.padEnd(24_001, 'x') }] }],
  ['approval command from an older revision', { approvalCommand: approvalFor([paint]) }],
  ['missing Status metadata', { tickets: [{ ...repair, markdown: repair.markdown.replace('Status:', 'State:') }] }],
  ['missing Blocked by metadata', { tickets: [{ ...repair, markdown: repair.markdown.replace('Blocked by:', 'Dependencies:') }] }],
  ['Status only in the body', { tickets: [{ ...repair, markdown: repair.markdown.replace('Status:', '## Details\nStatus:') }] }],
  ['zero dependency', { tickets: [repair, { ...paint, markdown: paint.markdown.replace('01', '00') }] }],
  ['unpadded dependency', { tickets: [repair, { ...paint, markdown: paint.markdown.replace('01', '1') }] }],
  ['dependency with unrelated suffix', { tickets: [repair, { ...paint, markdown: paint.markdown.replace('01', '01x') }] }],
  ['extra text before the title', { tickets: [{ ...repair, markdown: 'Draft\n' + repair.markdown }] }],
  ['duplicate status after inline hashes', { tickets: [{
    ...repair, markdown: repair.markdown + '\nRationale ## scope\n\nStatus: ready-for-agent\n',
  }] }],
  ['duplicate dependencies', { tickets: [{ ...repair, markdown: repair.markdown + '\nBlocked by: None\n' }] }],
  ['duplicate prerequisite', { tickets: [repair, { ...paint, markdown: paint.markdown.replace('01', '01, 01') }] }],
  ['self dependency', { tickets: [repair, { ...paint, markdown: paint.markdown.replace('01', '02') }] }],
  ['oversized payload', {}],
] as const)('rejects a proposal with %s even when its tickets receive matching approval', async (label, changes) => {
  const draft = isolatedDraft();
  const { app, startInitiative, repository, close } = draftLifecycleFixture(draft);
  try {
    const url = await startInitiative();
    expect((await app.inject({ method: 'POST', url: url + '/ticket-drafting/runs' })).statusCode).toBe(202);
    const { proposal, turn, reportUrl, folder } = draftConversation(draft);
    const invalid = { ...proposal([repair]), ...changes };
    const payload = JSON.stringify(invalid);
    turn(label === 'oversized payload' ? payload.padStart(128_001) : payload);
    turn(null, approvalFor([...invalid.tickets]));
    expect((await app.inject(reportUrl)).statusCode).toBe(404);
    expect(existsSync(join(repository, folder))).toBe(false);
  } finally {
    await close();
  }
});

test.each(['stale revision', 'assistant text', 'canceled user turn', 'extra text'] as const)(
  'waits for standalone approval of the latest proposal after %s', async boundary => {
    const draft = isolatedDraft();
    const { app, startInitiative, repository, close } = draftLifecycleFixture(draft);
    try {
      const url = await startInitiative();
      expect((await app.inject({ method: 'POST', url: url + '/ticket-drafting/runs' })).statusCode).toBe(202);
      const { proposal, turn, reportUrl, folder } = draftConversation(draft);
      const approved = approvalFor([repair, paint]);
      turn(JSON.stringify(proposal([repair])));
      turn('---  \r\n' + JSON.stringify({
        ...proposal([{ ...repair, markdown: repair.markdown.replaceAll('\n', '\r\n') }, paint]),
        approvalCommand: approved,
      }));
      if (boundary === 'stale revision') turn(null, approvalFor([repair]));
      if (boundary === 'assistant text') turn(approved);
      if (boundary === 'canceled user turn') turn(null, approved, 'canceled');
      if (boundary === 'extra text') turn(null, approved + '\nPlease proceed.');
      expect((await app.inject(reportUrl)).statusCode).toBe(404);
      expect(existsSync(join(repository, folder))).toBe(false);

      turn(null, approved);
      const report = await published(app, reportUrl);
      expect(report.json()).toMatchObject({
        text: 'Published 2 implementation tickets.',
        tickets: [{ label: '01-repair.md' }, { label: '02-paint.md' }],
      });
      expect(readdirSync(join(repository, folder)).sort()).toEqual(['01-repair.md', '02-paint.md']);
      expect(readFileSync(join(repository, folder, '01-repair.md'), 'utf8')).toBe(repair.markdown);
      expect((await app.inject(reportUrl + '/tickets/1')).body).toBe(paint.markdown);
    } finally {
      await close();
    }
  },
);

test.each(['isolated-host', 'replacement-host'])('draft recovery on %s still requires verified approval', async host => {
  const draft = isolatedDraft();
  const fixture = draftLifecycleFixture(draft, true);
  try {
    const url = await fixture.startInitiative();
    expect((await fixture.app.inject({ method: 'POST', url: url + '/ticket-drafting/runs' })).statusCode).toBe(202);
    const { proposal, turn, reportUrl, folder } = draftConversation(draft);
    turn(JSON.stringify(proposal([repair])));
    draft.host = host;
    draft.checked = Promise.withResolvers<void>();
    await fixture.restart();
    expect((await fixture.app.inject(reportUrl)).statusCode).toBe(404);
    expect(existsSync(join(fixture.repository, folder))).toBe(false);
    // A replacement host must not receive the subscription that could deliver approval.
    await draft.checked.promise;
    turn(null, approvalFor([repair]));
    await expect.poll(async () => (await fixture.app.inject(reportUrl)).statusCode,
      { timeout: 5_000 }).toBe(host === 'isolated-host' ? 200 : 404);
    expect(existsSync(join(fixture.repository, folder))).toBe(host === 'isolated-host');
    if (host === 'replacement-host') {
      draft.host = 'isolated-host';
      await fixture.restart();
      expect((await fixture.app.inject(reportUrl)).statusCode).toBe(200);
      expect(readFileSync(join(fixture.repository, folder, '01-repair.md'), 'utf8')).toBe(repair.markdown);
    }
  } finally {
    await fixture.close();
  }
});

test.each([
  ['local pc', 'Ticket drafting requires a separate Paseo host.'],
  [null, 'Home could not verify both Paseo hosts. Check the host connections and retry.'],
])('drafting fails closed if host verification returns %s', async (host, message) => {
  const draft = new class extends FakePaseo {
    override async hostId() {
      if (host === null) throw new Error('Host unavailable');
      return host;
    }
  }();
  const { app, startInitiative, close } = draftLifecycleFixture(draft);
  try {
    const url = await startInitiative();
    const response = await app.inject({ method: 'POST', url: url + '/ticket-drafting/runs' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ message });
    expect(draft.workspaces).toEqual([]);
    expect(draft.launches).toEqual([]);
  } finally {
    await close();
  }
});

test.each(['archived', 'deleted'] as const)('does not draft when the Initiative is %s during host verification', async state => {
  const checking = Promise.withResolvers<void>();
  const verified = Promise.withResolvers<string>();
  const draft = new class extends FakePaseo {
    override async hostId() {
      checking.resolve();
      return verified.promise;
    }
  }();
  const { app, startInitiative, close } = draftLifecycleFixture(draft);
  try {
    const url = await startInitiative();
    const drafting = Promise.resolve(app.inject({ method: 'POST', url: url + '/ticket-drafting/runs' }));
    await checking.promise;
    await app.inject({ method: 'POST', url: url + '/archive' });
    if (state === 'deleted') expect((await app.inject({ method: 'DELETE', url })).statusCode).toBe(204);
    verified.resolve('isolated-host');
    const rejected = await drafting;
    expect(rejected.statusCode).toBe(state === 'deleted' ? 404 : 409);
    if (state === 'deleted') expect(rejected.json()).toEqual({ message: 'Initiative not found.' });
    expect(draft.launches).toEqual([]);
  } finally {
    verified.resolve('isolated-host');
    await close();
  }
});

test('retains the dedicated draft workspace when tickets are published before the launch response is lost', async () => {
  const response = Promise.withResolvers<void>();
  const draft = new class extends FakePaseo {
    override async hostId() { return 'isolated-host'; }
    override async launch(intent: LaunchIntent): ReturnType<FakePaseo['launch']> {
      await super.launch(intent);
      await response.promise;
      throw new Error('Launch response lost after the result arrived');
    }
  }();
  const { app, startInitiative, close } = draftLifecycleFixture(draft);
  try {
    const url = await startInitiative();
    const drafting = Promise.resolve(app.inject({ method: 'POST', url: url + '/ticket-drafting/runs' }));
    await expect.poll(() => draft.launches.length).toBe(1);
    const { id, agentId, workspaceId } = draft.launches[0];
    const markdown = '# Repair the gate\n\nStatus: ready-for-agent\n\nBlocked by: None\n';
    const approval = 'Approve tickets ' + createHash('sha256')
      .update(JSON.stringify([['01-repair.md', markdown]])).digest('hex');
    draft.emit(agentId, {
      status: 'turn-ended', agentId, turnId: 'proposal', outcome: 'completed',
      finalMessage: JSON.stringify({ version: 1, runId: id, agentId, kind: 'ticket_proposal',
        tickets: [{ number: '01', slug: 'repair', markdown }],
      }),
    }, {
      status: 'turn-ended', agentId, turnId: 'approval', outcome: 'completed',
      userMessage: approval, finalMessage: null,
    });

    await expect.poll(async () => (await app.inject('/api/reports/' + id)).statusCode,
      { timeout: 5_000 }).toBe(200);
    await app.inject({ method: 'POST', url: url + '/archive' });
    expect((await app.inject({ method: 'DELETE', url })).statusCode).toBe(409);
    response.resolve();
    expect((await drafting).statusCode).toBe(202);
    expect((await app.inject({ method: 'DELETE', url })).statusCode).toBe(204);
    await expect.poll(() => draft.archivedWorkspaces).toEqual([workspaceId]);
  } finally {
    response.resolve();
    await close();
  }
});

test('publishes the maximum allowed proposal with padded numbers and bounded ticket content', async () => {
  const draft = isolatedDraft();
  const { app, startInitiative, repository, close } = draftLifecycleFixture(draft);
  try {
    const url = await startInitiative();
    expect((await app.inject({ method: 'POST', url: url + '/ticket-drafting/runs' })).statusCode).toBe(202);
    const { proposal, turn, reportUrl, folder } = draftConversation(draft);
    const first = { ...repair, slug: 'a'.repeat(78) + '-1', markdown: repair.markdown.padEnd(24_000, 'x') };
    const last = {
      number: '99', slug: 'finish-gate',
      markdown: '# Finish the gate\n\n**Status:** ready-for-agent\n**Blocked by:** 01,98\n\n## Details\nStatus: notes only\n',
    };
    const tickets = [
      first,
      ...Array.from({ length: 97 }, (_, index) => ({
        ...repair, number: String(index + 2).padStart(2, '0'), slug: 'repair-' + (index + 2),
      })),
      last,
    ];
    const command = approvalFor(tickets);
    turn(JSON.stringify({ ...proposal(tickets), approvalCommand: command }).padEnd(128_000));
    turn(null, command);
    const report = await published(app, reportUrl);
    expect(report.json().text).toBe('Published 99 implementation tickets.');
    expect(readdirSync(join(repository, folder))).toHaveLength(99);
    for (const [index, ticket] of [[0, first], [98, last]] as const) {
      const file = await app.inject(reportUrl + '/tickets/' + index);
      expect(file.statusCode).toBe(200);
      expect(file.body).toBe(ticket.markdown);
    }
  } finally {
    await close();
  }
});

test.each(['identical', 'different content', 'extra file', 'missing file'] as const)(
  'handles an approved draft retry when the tracker contains %s',
  async existing => {
    const draft = isolatedDraft();
    const { app, startInitiative, repository, close } = draftLifecycleFixture(draft);
    try {
      const url = await startInitiative();
      expect((await app.inject({ method: 'POST', url: url + '/ticket-drafting/runs' })).statusCode).toBe(202);
      const { proposal, turn, reportUrl, folder } = draftConversation(draft);
      const target = join(repository, folder);
      mkdirSync(target, { recursive: true });
      const previous = existing === 'different content' ? '# Do not replace this file\n' : repair.markdown;
      if (existing !== 'missing file') writeFileSync(join(target, '01-repair.md'), previous);
      if (existing === 'extra file') writeFileSync(join(target, 'notes.md'), 'Do not delete these notes.');
      turn(JSON.stringify(proposal([repair])));
      expect((await app.inject(reportUrl)).statusCode).toBe(404);

      turn(null, approvalFor([repair]));
      const report = existing === 'identical' ? await published(app, reportUrl) : await app.inject(reportUrl);
      if (existing === 'identical') {
        expect(report.statusCode).toBe(200);
        expect(report.json()).toMatchObject({
          text: 'Published 1 implementation ticket.',
          tickets: [{ label: '01-repair.md', href: reportUrl + '/tickets/0' }],
        });
      } else {
        expect(report.statusCode).toBe(404);
      }
      if (existing === 'missing file') expect(readdirSync(target)).toEqual([]);
      else expect(readFileSync(join(target, '01-repair.md'), 'utf8')).toBe(previous);
      if (existing === 'extra file') expect(readFileSync(join(target, 'notes.md'), 'utf8')).toBe('Do not delete these notes.');
    } finally {
      await close();
    }
  },
);

test.each([
  { name: 'no isolated project mapping', mapped: false, instructions: null,
    message: 'Configure an isolated draft checkout for the Initiative repository.' },
  { name: 'missing tracker instructions', mapped: true, instructions: null },
  { name: 'remote tracker with a local-path example', mapped: true,
    instructions: '# Issue tracker: GitHub\n\n.scratch/<feature-slug>/issues/<NN>-<slug>.md' },
  { name: 'local tracker with an unsupported layout', mapped: true,
    instructions: '# Issue tracker: Local Markdown\n\n.scratch/<feature-slug>/tickets/<NN>-<slug>.md' },
  { name: 'local tracker mentioned only in body text', mapped: true,
    instructions: 'Example heading: # Issue tracker: Local Markdown\n\n.scratch/<feature-slug>/issues/<NN>-<slug>.md' },
  { name: 'local tracker heading with extra text', mapped: true,
    instructions: '# Issue tracker: Local Markdown or remote\n\n.scratch/<feature-slug>/issues/<NN>-<slug>.md' },
])('does not start a Paseo draft with $name', async ({ mapped, instructions, message }) => {
  const draft = isolatedDraft();
  const { app, startInitiative, repository, close } = draftLifecycleFixture(draft, false, mapped);
  try {
    const url = await startInitiative();
    const tracker = join(repository, 'docs/agents/issue-tracker.md');
    if (instructions === null) rmSync(tracker);
    else writeFileSync(tracker, instructions);
    const rejected = await app.inject({ method: 'POST', url: url + '/ticket-drafting/runs' });
    expect(rejected.statusCode).toBe(409);
    expect(rejected.json()).toEqual({
      message: message ?? 'Set up a supported local Markdown tracker in the Initiative repository before drafting.',
    });
    expect(draft.workspaces).toEqual([]);
    expect(draft.launches).toEqual([]);
  } finally {
    await close();
  }
});

test('the isolated Paseo session receives the proposal and approval protocol', async () => {
  const agentId = 'gate-agent';
  const workspaceId = 'gate-draft';
  const create = vi.fn(async (_options: { prompt: string }) => ({
    address: { serverId: 'isolated-host', agentId }, workspaceId,
  }));
  vi.mocked(createPaseoClient).mockReturnValueOnce({
    workspaces: { ref: () => ({ agents: { create } }) },
  } as unknown as PaseoClient);
  const adapter = new PaseoSdk('http://paseo.invalid', 'isolated-host');
  const specReference = 'docs/gate.md';
  await adapter.launch({
    id: 'gate-run', agentId, workspaceId, hostId: 'isolated-host', model: 'test-model',
    topicId: 'gate', taskId: 'draft', task: 'Draft gate tickets', context: '{}',
    ticketDraft: { specReference, repository: '/draft/gate' },
  });
  const prompt = create.mock.calls[0][0].prompt;
  const [command] = prompt.split('\n');
  expect(command).toBe('/to-tickets docs/gate.md');
  expect(prompt).toMatch(/approved Spec.*full proposal in Paseo/i);
  expect(prompt).toMatch(/Never write tickets to the tracker.*Home alone publishes after approval/i);
  expect(prompt).toMatch(/show the user an approval command for the exact proposal/i);
  expect(prompt).toMatch(/SHA-256.*UTF-8.*\[filename, markdown\].*Normalize CRLF to LF/i);
  expect(prompt).toMatch(/send that exact command as a standalone reply in Paseo/i);
  expect(prompt).toMatch(/comma-separated earlier ticket numbers.*consecutively from 01/i);
  expect(prompt).toMatch(/For revisions, return the complete updated proposal/i);

  const example = JSON.parse(prompt.split('\n').at(-1)!);
  expect(example).toMatchObject({
    version: 1, kind: 'ticket_proposal', runId: 'gate-run', agentId, approvalCommand: 'Approve tickets <hash>',
    tickets: [{ number: '01', slug: expect.stringMatching(/^[a-z0-9]+$/) }],
  });
  expect(example.tickets[0].markdown).toMatch(/^# .+\n\nStatus: ready-for-agent\n\nBlocked by: None\n/);
});

test('approval cannot publish a draft into a replacement tracker checkout', async () => {
  const draft = isolatedDraft();
  const { app, startInitiative, repository, close } = draftLifecycleFixture(draft);
  const original = repository + '-original';
  try {
    const url = await startInitiative();
    expect((await app.inject({ method: 'POST', url: url + '/ticket-drafting/runs' })).statusCode).toBe(202);
    const { proposal, turn, reportUrl, folder } = draftConversation(draft);
    turn(JSON.stringify(proposal([repair])));
    renameSync(repository, original);
    mkdirSync(repository);
    renameSync(join(original, 'docs'), join(repository, 'docs'));

    turn(null, approvalFor([repair]));
    expect((await app.inject(reportUrl)).statusCode).toBe(404);
    expect(existsSync(join(repository, folder))).toBe(false);
    expect(existsSync(join(original, folder))).toBe(false);
  } finally {
    await close();
    rmSync(original, { recursive: true, force: true });
  }
});
