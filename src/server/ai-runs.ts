import { resolveIncludedTopics } from './topic-context.ts';
import { rejectArchivedTopic, topicWriteGuard } from './topic-write-guard.ts';
import type { FastifyInstance } from 'fastify';
import { resolve } from 'node:path';
import type { PaseoBrowserOrigin } from '../domain/ai.ts';
import { reportText } from '../domain/report.ts';
import type { RecoverableRun } from './ai-store.ts';
import type { LaunchIntent, PaseoAdapter, RunObservation, SessionAddress, WorkspaceIntent } from './paseo-adapter.ts';
import { prepareResultDirectory, publishedResult } from './paseo-result-file.ts';
import { localImplementationTracker, localTicket, publishTickets, ticketApprovalCommand, ticketProposal } from './ticket-drafting.ts';
import type { WorkflowStore } from './workflow-store.ts';

export interface AiOptions {
  paseo: PaseoAdapter;
  draftHost?: { paseo: PaseoAdapter; browser?: PaseoBrowserOrigin; projects: Record<string, { repository: string; projectId?: string }> };
  repository: string;
  projectId?: string;
  model?: string;
  resultDirectory?: string;
  wayfinderTracker?: string;
  initiativeProjects?: Record<string, { repository: string; projectId?: string }>;
}

function workspaceMatchesProject(
  workspace: { repository: string; projectId: string | null },
  project: { repository: string; projectId?: string },
): boolean {
  return workspace.repository === project.repository && workspace.projectId === (project.projectId ?? null);
}

async function draftHostError(config: AiOptions, draft: PaseoAdapter): Promise<string | undefined> {
  if (!config.draftHost) return;
  try {
    const [ordinaryHost, isolatedHost] = await Promise.all([config.paseo.hostId(), draft.hostId()]);
    if (ordinaryHost === isolatedHost) return 'Ticket drafting requires a separate Paseo host.';
  } catch {
    return 'Home could not verify both Paseo hosts. Check the host connections and retry.';
  }
}

function sameSession(intent: LaunchIntent, address: SessionAddress | null): boolean {
  return address?.hostId === intent.hostId && address.agentId === intent.agentId && address.workspaceId === intent.workspaceId;
}

export function registerAiRuns(
  app: FastifyInstance, store: WorkflowStore, now: () => Date, validRequestId: (value: unknown) => value is string, config?: AiOptions,
  provisionWorkspace?: (workspace: WorkspaceIntent) => Promise<void>,
) {
  const observers = new Map<string, () => void>();
  const inFlight = new Map<string, Promise<void>>();
  let recoveryTimer: ReturnType<typeof setInterval> | undefined;
  let stopping = false;

  const draftPaseo = config?.draftHost?.paseo ?? config?.paseo;
  function draftProject(repository: string) {
    return config?.draftHost?.projects[resolve(repository)];
  }

  function stopObserving(runId: string) {
    observers.get(runId)?.();
    observers.delete(runId);
  }

  function draftStillEligible(launch: LaunchIntent, reference: string, project: { repository: string; projectId?: string }) {
    const workspace = store.ai.workspace(launch.topicId);
    const spec = store.getTopic(launch.topicId)?.initiative?.spec;
    return spec?.approvedAt && spec.reference === reference &&
      workspace && workspaceMatchesProject(workspace, project) &&
      store.ai.recoverableRuns(launch.taskId).some(run => run.id === launch.id);
  }

  function publishApprovedDraft(launch: LaunchIntent): boolean {
    const saved = store.ai.ticketProposal(launch.id);
    if (!saved?.approvalTurnId || !launch.ticketDraft || !config || !draftPaseo?.supportsIsolatedTicketDrafts) return false;

    const project = config.initiativeProjects?.[launch.topicId] ?? config;
    if (!draftStillEligible(launch, launch.ticketDraft.specReference, project)) return false;
    const checkout = localImplementationTracker(project.repository);
    if (!checkout) return false;

    try {
      const tickets = publishTickets(checkout, launch.id, saved.proposal);
      if (!store.ai.acceptReport(launch, saved.turnId,
        'Published ' + tickets.length + (tickets.length === 1 ? ' implementation ticket.' : ' implementation tickets.'),
        now().toISOString(), tickets)) return false;
      stopObserving(launch.id);
      return true;
    } catch (error) {
      app.log.error({ err: error, runId: launch.id }, 'Home could not publish the approved tickets');
      return false;
    }
  }

  function handleObservation(launch: LaunchIntent, observation: RunObservation) {
    switch (observation.status) {
      case 'turn-ended':
      case 'turn-succeeded':
        handleTurn(launch, observation);
        return;
      case 'awaiting-reply':
        if (observation.completedBetween && store.ai.canRecoverSidecar(launch.id) &&
            acceptResult(launch, '', publishedResult(launch, observation.completedBetween), true)) return;
    }
    store.ai.setStatus(launch.id, observation.status);
  }

  function handleTurn(launch: LaunchIntent, observation: Extract<RunObservation, { status: 'turn-ended' | 'turn-succeeded' }>) {
    if (observation.agentId !== launch.agentId) return;
    if (observation.status === 'turn-succeeded') {
      if (observation.turnId) store.ai.recordSuccessfulTurn(launch.id, observation.turnId);
      return;
    }
    if (observation.outcome !== 'completed') {
      store.ai.failTurn(launch.id, observation.turnId);
      return;
    }
    if (observation.turnId) handleCompletedTurn(launch, observation);
  }

  function handleCompletedTurn(launch: LaunchIntent, observation: Extract<RunObservation, { status: 'turn-ended' }>) {
    if (launch.ticketDraft && observation.userMessage) {
      const saved = store.ai.ticketProposal(launch.id);
      if (saved && observation.userMessage.trim() === ticketApprovalCommand(saved.proposal) &&
          store.ai.approveTicketProposal(launch.id, saved.proposal.revision, observation.turnId)) {
        publishApprovedDraft(launch);
        store.ai.checkSuccessfulTurn(launch.id, observation.turnId);
        return;
      }
    }
    if (acceptResult(launch, observation.turnId, observation.finalMessage)) return;
    if (observation.finalMessage === null && store.ai.canRecoverSidecar(launch.id) &&
        acceptResult(launch, observation.turnId, publishedResult(launch), true)) return;
    if (observation.finalMessage !== null || observation.userMessage) store.ai.checkSuccessfulTurn(launch.id, observation.turnId);
  }

  function acceptResult(launch: LaunchIntent, turnId: string, message: string | null, fromFile = false): boolean {
    if (launch.ticketDraft) {
      const checkout = !fromFile && localImplementationTracker(launch.ticketDraft.repository);
      const proposal = checkout && ticketProposal(message, launch, checkout);
      if (proposal) {
        store.ai.saveTicketProposal(launch.id, turnId, proposal);
        store.ai.setStatus(launch.id, 'awaiting-reply');
      }
      return false;
    }
    const text = reportText(message, launch.id, launch.agentId, fromFile);
    if (!text || !store.ai.acceptReport(launch, turnId, text, now().toISOString())) return false;
    stopObserving(launch.id);
    return true;
  }

  async function observeRecoverableRun(paseo: PaseoAdapter, launch: LaunchIntent, run: RecoverableRun): Promise<boolean> {
    const unsubscribe = await paseo.observe(launch, observation => {
      if (stopping) return;
      try {
        handleObservation(launch, observation);
      } catch (error) {
        app.log.error({ err: error, runId: run.id }, 'Home could not process the Paseo run update');
      }
    }, {
      successfulTurns: () => store.ai.uncheckedSuccessfulTurns(run.id),
      ...(run.ticketDraft && { checkedTurns: () => store.ai.checkedDraftTurns(run.id) }),
      subscriptionLost: () => stopObserving(run.id),
    });
    if (stopping || !store.ai.recoverableRuns(run.taskId).some(current => current.id === run.id)) {
      unsubscribe();
      return false;
    }
    observers.set(run.id, unsubscribe);
    return true;
  }

  async function confirmRecoveredDispatch(paseo: PaseoAdapter, launch: LaunchIntent, found: boolean) {
    try {
      // Possession of a session alone does not confirm dispatch. Resume its original keyed launch.
      const address = await paseo.launch(launch);
      if (!sameSession(launch, address)) throw new Error('Paseo returned a different session.');
      store.ai.confirmSession(launch);
    } catch (error) {
      store.ai.markLaunchUncertain(launch, found);
      throw error;
    }
  }

  async function resumeRecoveredRun(paseo: PaseoAdapter, launch: LaunchIntent, run: RecoverableRun) {
    const mustConfirm = !run.dispatched;
    const found = mustConfirm && Boolean(run.hostId) && sameSession(launch, await paseo.findSession(launch));
    if (stopping) return;
    if (!observers.has(run.id) && !await observeRecoverableRun(paseo, launch, run)) return;
    if (mustConfirm) await confirmRecoveredDispatch(paseo, launch, found);
  }

  function publishRecoveredDraft(run: RecoverableRun) {
    return run.ticketDraft && run.hostId && run.model && publishApprovedDraft({ ...run, hostId: run.hostId, model: run.model });
  }

  async function establishRecoveredDraftWorkspace(
    paseo: PaseoAdapter, launch: LaunchIntent, workspace: WorkspaceIntent, project: NonNullable<ReturnType<typeof draftProject>>,
  ) {
    const workspaceId = await paseo.createWorkspace({ ...workspace, workspaceId: launch.workspaceId,
      repository: project.repository, projectId: project.projectId ?? null });
    if (workspaceId !== launch.workspaceId) throw new Error('Paseo returned a different draft workspace.');
    store.ai.establishDraftWorkspace(launch);
  }

  function reconcile(run: RecoverableRun): Promise<void> | undefined {
    if (!config || !provisionWorkspace || stopping) return;
    const paseo = run.ticketDraft ? draftPaseo : config.paseo;
    if (!paseo || (run.ticketDraft && !paseo.supportsIsolatedTicketDrafts)) return;
    if (publishRecoveredDraft(run)) return;
    const workspace = store.ai.workspace(run.topicId)!;
    const isolatedProject = run.ticketDraft && config.draftHost && draftProject(run.ticketDraft.repository);
    if (run.ticketDraft && config.draftHost && (!isolatedProject || run.workspaceId === workspace.workspaceId)) return;
    if (run.dispatched && observers.has(run.id)) return;
    return inFlight.get(run.id) ?? recoverRun(run, paseo, workspace, isolatedProject, config.paseo, provisionWorkspace);
  }

  function recoverRun(
    run: RecoverableRun, paseo: PaseoAdapter, workspace: WorkspaceIntent,
    isolatedProject: ReturnType<typeof draftProject> | false, regularPaseo: PaseoAdapter,
    provision: NonNullable<typeof provisionWorkspace>,
  ): Promise<void> {
    const mustConfirm = !run.dispatched;
    const work = store.duringTopicWork(run.topicId, async () => {
      try {
        const hostId = await paseo.hostId();
        if (isolatedProject && !run.hostId && hostId === await regularPaseo.hostId()) {
          throw new Error('Ticket drafting requires a separate Paseo host.');
        }
        if (stopping) return;
        if (run.hostId && hostId !== run.hostId) throw new Error('The run belongs to a different Paseo host.');
        const model = run.model ?? await paseo.defaultModel();
        if (stopping || !store.ai.recoverableRuns(run.taskId).some(current => current.id === run.id)) return;
        const launch = store.ai.bindLaunch(run, hostId, model);
        if (!isolatedProject) await provision(workspace);
        else if (mustConfirm) await establishRecoveredDraftWorkspace(paseo, launch, workspace, isolatedProject);

        await resumeRecoveredRun(paseo, launch, run);
      } catch (error) {
        if (!stopping) app.log.warn({ err: error, runId: run.id }, 'Home could not reconcile the Paseo run');
      }
    }).finally(() => inFlight.delete(run.id));
    inFlight.set(run.id, work);
    return work;
  }

  if (config) {
    function recover() {
      for (const run of store.ai.recoverableRuns()) void reconcile(run);
    }
    app.addHook('onReady', async () => {
      recover();
      recoveryTimer = setInterval(recover, 5_000).unref();
    });
  }

  app.get('/api/reports/pending', () => store.ai.pendingReports());
  app.get<{ Params: { reportId: string } }>('/api/reports/:reportId', (request, reply) => {
    const report = store.ai.report(request.params.reportId);
    return report ? { ...report, topicArchived: store.isTopicArchived(report.topicId) }
      : reply.code(404).send({ message: 'Report not found.' });
  });
  app.get<{ Params: { reportId: string; index: string } }>('/api/reports/:reportId/tickets/:index', (request, reply) => {
    const { reportId, index } = request.params;
    const saved = /^\d+$/.test(index) ? store.ai.ticketReference(reportId, Number(index)) : null;
    const text = saved && localTicket(saved.repository, reportId, saved.reference);
    return text === null
      ? reply.code(404).send({ message: 'Implementation ticket not found.' })
      : reply.header('X-Content-Type-Options', 'nosniff').type('text/plain; charset=utf-8').send(text);
  });
  app.post<{ Params: { reportId: string } }>('/api/reports/:reportId/review', (request, reply) => {
    const report = store.ai.report(request.params.reportId);
    if (!report) return reply.code(404).send({ message: 'Report not found.' });
    const archived = rejectArchivedTopic(store, report.topicId, reply);
    if (archived) return archived;
    store.ai.reviewReport(report.id, now().toISOString());
    return reply.code(204).send();
  });

  app.post<{ Params: { topicId: string } }>('/api/topics/:topicId/ticket-drafting/runs', topicWriteGuard(store), async (request, reply) => {
    const topic = store.getTopic(request.params.topicId);
    if (!topic?.initiative) return reply.code(404).send({ message: 'Initiative not found.' });
    const spec = topic.initiative.spec;
    if (!spec?.approvedAt) return reply.code(409).send({ message: 'Approve the linked Spec before drafting tickets.' });
    if (!config) return reply.code(503).send({ message: 'Paseo is not configured.' });

    if (!draftPaseo?.supportsIsolatedTicketDrafts) {
      return reply.code(503).send({ message: 'This Paseo host cannot isolate ticket drafts from tracker writes. Home cannot start ticket drafting.' });
    }
    const project = config.initiativeProjects?.[topic.id] ?? config;
    const projectError = draftProjectError(topic.id, project);
    if (projectError) return reply.code(409).send({ message: projectError });
    const hostError = await draftHostError(config, draftPaseo);
    if (hostError) return reply.code(503).send({ message: hostError });
    const archived = rejectArchivedTopic(store, topic.id, reply);
    if (archived) return archived;
    const current = store.getTopic(topic.id);
    if (!current?.initiative) return reply.code(404).send({ message: 'Initiative not found.' });
    const currentSpec = current.initiative.spec;
    if (!currentSpec?.approvedAt || currentSpec.reference !== spec.reference) {
      return reply.code(409).send({ message: 'Approve the linked Spec before drafting tickets.' });
    }
    const intent = store.ai.beginTicketDraft(current, currentSpec.reference,
      { ...project, model: config.draftHost ? undefined : config.model }, now().toISOString(), Boolean(config.draftHost));
    if (intent.status !== 'ineligible') await reconcile(intent.run);
    return reply.code(202).send(store.getTopic(topic.id));
  });

  function draftProjectError(topicId: string, project: { repository: string; projectId?: string }): string | undefined {
    if (config?.draftHost && !draftProject(project.repository)) {
      return 'Configure an isolated draft checkout for the Initiative repository.';
    }
    if (!localImplementationTracker(project.repository)) {
      return 'Set up a supported local Markdown tracker in the Initiative repository before drafting.';
    }
    const workspace = store.ai.workspace(topicId);
    if (workspace && !workspaceMatchesProject(workspace, project)) {
      return 'This Initiative already has a Paseo workspace in a different project.';
    }
  }

  app.post<{ Params: { topicId: string; taskId: string }; Body: { includedTopicIds?: unknown } }>('/api/topics/:topicId/tasks/:taskId/runs', topicWriteGuard(store), async (request, reply) => {
    const { topicId, taskId } = request.params;
    const topic = store.getTopic(topicId);
    const task = topic?.thread.find(entry => entry.kind === 'task' && entry.id === taskId);
    if (!topic || task?.kind !== 'task') return reply.code(404).send({ message: 'Task not found.' });
    if (store.ai.isTicketDraftTask(taskId)) return reply.code(409).send({ message: 'Use the Initiative ticket drafting action.' });
    if (!config) return reply.code(503).send({ message: 'Paseo is not configured.' });

    const resultDirectory = config.resultDirectory && prepareResultDirectory(config.resultDirectory);
    const { includedTopicIds = [] } = request.body ?? {};
    if (!Array.isArray(includedTopicIds) || !includedTopicIds.every(validRequestId)) {
      return reply.code(400).send({ message: 'Choose valid Topics to include.' });
    }
    const included = resolveIncludedTopics([...new Set(includedTopicIds)].filter(id => id !== topicId), id => store.getTopic(id));
    if (included.status) return reply.code(included.status).send({ message: included.message });
    const project = config.initiativeProjects?.[topicId] ?? config;
    const workspace = store.ai.workspace(topicId);
    if (workspace && (workspace.repository !== project.repository || workspace.projectId !== (project.projectId ?? null))) {
      return reply.code(409).send({ message: 'This Topic already has a Paseo workspace in a different project.' });
    }
    const intent = store.ai.begin(topic, task, { ...project, model: config.model, resultDirectory }, now().toISOString(), included.topics);
    if (intent.status === 'ineligible') return reply.code(409).send({ message: 'Choose an open AI task.' });
    await reconcile(intent.run);
    return reply.code(202).send(store.getTopic(topicId));
  });

  return async () => {
    stopping = true;
    clearInterval(recoveryTimer);
    for (const unsubscribe of observers.values()) unsubscribe();
    await config?.paseo.close();
    await config?.draftHost?.paseo.close();
    await Promise.all(inFlight.values());
  };
}
