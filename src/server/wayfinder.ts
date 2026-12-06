import { rejectArchivedTopic, topicWriteGuard } from './topic-write-guard.ts';
import type { FastifyInstance } from 'fastify';
import type { AiOptions } from './ai-runs.ts';
import { sameSession, type LaunchIntent, type RunObservation, type WorkspaceIntent } from './paseo-adapter.ts';
import { prepareResultDirectory, publishedResult } from './paseo-result-file.ts';
import { sameCheckout, trackerCheckout, trackerChild, trackerMap, trackerSpec, type TrackerCheckout } from './wayfinder-tracker.ts';
import type { WorkflowStore } from './workflow-store.ts';

export function registerWayfinder(
  app: FastifyInstance, store: WorkflowStore, now: () => Date,
  validRequestId: (value: unknown) => value is string, config?: AiOptions, provisionWorkspace?: (workspace: WorkspaceIntent) => Promise<void>,
) {
  const runs = store.wayfinder;
  type StoredRun = NonNullable<ReturnType<typeof runs.run>>;
  const observers = new Map<string, () => void>();
  const inFlight = new Map<string, Promise<void>>();
  let stopping = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  function stopObserving(id: string) {
    observers.get(id)?.();
    observers.delete(id);
  }

  function accept(id: string, text: string | null, published: boolean): boolean {
    const run = runs.run(id);
    if (!run || run.status === 'completed' || run.status === 'no-map') return true;
    let result;
    try { result = JSON.parse(text ?? 'null'); } catch { return false; }
    if (result?.version !== 1 || result.runId !== id ||
        (published ? result.agentId !== run.agentId : result.agentId !== undefined && result.agentId !== run.agentId)) {
      return false;
    }
    if (result.kind === 'no_map') {
      runs.status(id, 'no-map');
    } else if (result.kind === 'wayfinder_map') {
      const map = trackerMap(run.checkout, result.path);
      if (!map) {
        runs.status(id, 'reference-unavailable');
        return false;
      }
      if (!runs.saveMap(run, run.checkout, map, now().toISOString())) return false;
    } else {
      return false;
    }
    stopObserving(id);
    return true;
  }

  function observe(launch: LaunchIntent, observation: RunObservation) {
    if (observation.status !== 'turn-ended' && observation.status !== 'turn-succeeded') {
      runs.status(launch.id, observation.status);
      return;
    }
    if (observation.agentId !== launch.agentId || !observation.turnId) return;
    if (observation.status === 'turn-succeeded') {
      runs.recordSuccess(launch.id, observation.turnId);
    } else if (observation.outcome === 'completed') {
      if (!accept(launch.id, observation.finalMessage, false)) runs.status(launch.id, 'awaiting-reply');
      if (observation.finalMessage !== null) runs.forgetSuccess(launch.id, observation.turnId);
    } else {
      runs.forgetSuccess(launch.id, observation.turnId);
      runs.status(launch.id, 'unfinished');
    }
  }

  async function provision(run: StoredRun, launch: LaunchIntent, paseo: AiOptions['paseo']) {
    if (run.workspace.topicId === run.topicId && provisionWorkspace) {
      store.ai.bindWorkspace(run.topicId, launch.hostId);
      await provisionWorkspace(run.workspace);
      return;
    }
    if (await paseo.createWorkspace(run.workspace) !== launch.workspaceId) {
      throw new Error('Paseo returned a different workspace.');
    }
    runs.establishWorkspace(run.id);
  }

  async function subscribe(launch: LaunchIntent, paseo: AiOptions['paseo']) {
    if (observers.has(launch.id)) return true;
    const unsubscribe = await paseo.observe(launch, event => {
      if (stopping) return;
      try { observe(launch, event); } catch (error) {
        app.log.error({ err: error, runId: launch.id }, 'Home could not process the Wayfinder result');
      }
    }, {
      successfulTurns: () => runs.successfulTurns(launch.id),
      subscriptionLost: () => stopObserving(launch.id),
    });
    const status = runs.run(launch.id)?.status;
    if (stopping || status === 'completed' || status === 'no-map') {
      unsubscribe();
      return false;
    }
    observers.set(launch.id, unsubscribe);
    return true;
  }

  async function dispatch(run: StoredRun, launch: LaunchIntent, paseo: AiOptions['paseo']) {
    const current = runs.run(run.id);
    if (!current || current.status === 'completed' || current.status === 'no-map') return;
    if (!sameCheckout(run.checkout)) {
      runs.status(run.id, 'reference-unavailable');
      return;
    }
    const address = await paseo.launch(launch);
    if (!sameSession(launch, address)) {
      throw new Error('Paseo returned a different session.');
    }
    runs.confirm(run.id);
  }

  function reconcile(run: StoredRun) {
    if (!config || stopping) return;
    const { paseo } = config;
    const existing = inFlight.get(run.id);
    if (existing) return existing;
    const published = publishedResult(run);
    if (published && run.hostId && accept(run.id, published, true)) return;
    if (observers.has(run.id) && run.confirmed) return;
    if (!sameCheckout(run.checkout)) {
      runs.status(run.id, 'reference-unavailable');
      return;
    }

    const work = store.duringTopicWork(run.topicId, async () => {
      try {
        const host = await paseo.hostId();
        if (run.hostId && run.hostId !== host) throw new Error('The exploration belongs to another Paseo host.');
        const launch = runs.bind(run, host, run.model ?? await paseo.defaultModel());
        if (stopping) return;
        if (!run.confirmed) await provision(run, launch, paseo);
        if (stopping) return;
        if (!observers.has(run.id) && !await subscribe(launch, paseo)) return;
        if (!stopping && !run.confirmed) await dispatch(run, launch, paseo);
      } catch (error) {
        if (stopping) return;
        runs.status(run.id, 'launch-uncertain');
        app.log.warn({ err: error, runId: run.id }, 'Home could not reconnect to Wayfinder');
      }
    }).finally(() => inFlight.delete(run.id));
    inFlight.set(run.id, work);
    return work;
  }

  function topicWorkspace(
    topic: NonNullable<ReturnType<typeof store.getTopic>>,
    project: Parameters<typeof store.ai.reserveWorkspace>[1],
    checkout: TrackerCheckout,
  ) {
    const existing = store.ai.workspace(topic.id);
    const topicCheckout = trackerCheckout(existing?.repository ?? project.repository);
    if (topicCheckout?.root !== checkout.root || topicCheckout.identity !== checkout.identity) return undefined;
    return existing ?? store.ai.reserveWorkspace(topic, project);
  }

  if (config) {
    const recover = () => {
      for (const run of runs.pending()) void reconcile(run);
    };
    app.addHook('onReady', async () => {
      recover();
      timer = setInterval(recover, 2_000).unref();
    });
  }

  function sourceUrl(run: StoredRun) {
    return '/topics/' + run.topicId + (run.sourceCaptureId ? '#capture-' + run.sourceCaptureId : '');
  }

  function source(run: StoredRun) {
    return { url: sourceUrl(run), kind: run.sourceCaptureId ? 'capture' : 'topic' };
  }

  function sameSource(run: StoredRun, topicId: string, captureId?: string) {
    return run.topicId === topicId && run.sourceCaptureId === (captureId ?? null);
  }

  function configuredCheckout() {
    return config ? trackerCheckout(config.wayfinderTracker ?? config.repository) : null;
  }

  async function launchTopic(topic: NonNullable<ReturnType<typeof store.getTopic>>, capture: typeof topic.captures[number] | undefined, id: string, reply: import('fastify').FastifyReply) {
    const topicId = topic.id;
    const captureId = capture?.id;
    const checkout = configuredCheckout();
    if (!config || !checkout) return reply.code(503).send({ message: 'The Wayfinder tracker is unavailable.' });
    const directory = config.resultDirectory && prepareResultDirectory(config.resultDirectory);
    const project = config.initiativeProjects?.[topicId] ?? config;
    const workspace = topicWorkspace(topic, project, checkout);
    const run = runs.begin(id, topicId, topic, checkout, directory, config.model, workspace, capture || undefined);
    if (!sameSource(run, topicId, captureId)) return reply.code(409).send({ message: captureId ? 'This request belongs to another Capture.' : 'This request belongs to another exploration.' });
    await reconcile(run);
    return reply.code(202).send(store.getTopic(topicId));
  }

  for (const route of ['/api/topics/:topicId/wayfinder']) app.post<{ Params: { topicId: string; captureId?: string }; Body: { requestId?: unknown } }>(
    route, topicWriteGuard(store), async (request, reply) => {
      const { topicId, captureId } = request.params;
      const topic = store.getTopic(topicId);
      if (!topic) return reply.code(404).send({ message: 'Topic not found.' });
      const capture = captureId && topic.captures.find(candidate => candidate.id === captureId);
      if (captureId && !capture) return reply.code(404).send({ message: 'Capture not found.' });
      const id = request.body?.requestId;
      if (!validRequestId(id)) return reply.code(400).send({ message: 'Wayfinder request ID is invalid.' });
      return launchTopic(topic, capture || undefined, id, reply);

    },
  );

  app.get<{ Params: { id: string }; Querystring: { child?: string; spec?: string } }>('/api/wayfinder/:id/document', (request, reply) => {
    const run = runs.run(request.params.id);
    if (!run) return reply.code(404).send({ message: 'Wayfinder exploration not found.' });
    const origin = source(run);
    const map = run.map && trackerMap(run.checkout, run.map.path);
    if (!map || map.identity !== run.map?.identity) {
      return reply.code(404).send({ message: 'The Wayfinder map is unavailable.', source: origin, canRelink: !store.isTopicArchived(run.topicId) });
    }
    const { child, spec } = request.query;
    const linkedSpec = child === undefined ? trackerSpec(run.checkout, map.path) : null;
    const document = spec === '1' ? linkedSpec : child === undefined ? map : trackerChild(run.checkout, map.path, child);
    if (!document) return reply.code(404).send({
      message: spec === '1' ? 'The Spec is unavailable.' : 'The Wayfinder child ticket is unavailable.',
      source: origin,
    });
    return { markdown: document.markdown, source: origin, hasSpec: Boolean(linkedSpec) };
  });

  app.post<{ Params: { id: string }; Body: { path?: unknown } }>('/api/wayfinder/:id/relink', (request, reply) => {
    const run = runs.run(request.params.id);
    if (!run) return reply.code(404).send({ message: 'Wayfinder exploration not found.' });
    const archived = rejectArchivedTopic(store, run.topicId, reply);
    if (archived) return archived;
    const existing = run.map && trackerMap(run.checkout, run.map.path);
    if (run.status === 'no-map' || (existing && existing.identity === run.map?.identity)) {
      return reply.code(409).send({ message: 'This exploration does not need a replacement map.' });
    }
    const checkout = config && trackerCheckout(config.wayfinderTracker ?? config.repository);
    const map = checkout && trackerMap(checkout, request.body?.path);
    if (!checkout || !map) return reply.code(400).send({ message: 'Enter the exact path to a Wayfinder map in the configured tracker.' });
    if (!runs.saveMap(run, checkout, map, now().toISOString(), true)) {
      return reply.code(409).send({ message: 'This map is already linked or the exploration changed.' });
    }
    stopObserving(run.id);
    return reply.code(204).send();
  });

  return async () => {
    stopping = true;
    clearInterval(timer);
    for (const id of observers.keys()) stopObserving(id);
    await Promise.all(inFlight.values());
  };
}




