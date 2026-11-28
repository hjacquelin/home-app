import { topicWriteGuard } from './topic-write-guard.ts';
import { readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { captureText } from '../domain/capture.ts';
import type { WorkflowStore } from './workflow-store.ts';

interface TopicParams {
  topicId: string;
}

interface StartInitiativeBody {
  title?: unknown;
  summary?: unknown;
  specReference?: unknown;
}

const webReference = /^https?:\/\//i;
const referenceError = 'Enter an HTTP or HTTPS URL or a repo-relative Markdown path for the Spec.';

function specReference(input: unknown): string | null {
  const reference = captureText(input)?.trim();
  if (!reference || /[\u0000-\u001f\u007f\\]/u.test(reference)) return null;
  if (webReference.test(reference)) {
    const url = URL.parse(reference);
    return url && !url.username && !url.password ? url.href : null;
  }
  if (!reference.toLowerCase().endsWith('.md') || /[:?#]/u.test(reference)) return null;
  return reference.split('/').every(segment => segment && segment !== '.' && segment !== '..') ? reference : null;
}

export function registerInitiatives(app: FastifyInstance, store: WorkflowStore, now: () => Date, repoPath: (topicId: string) => string) {
  app.post<{ Params: TopicParams & { captureId: string }; Body: StartInitiativeBody }>(
    '/api/topics/:topicId/captures/:captureId/initiative', topicWriteGuard(store), (request, reply) => {
      const { topicId, captureId } = request.params;
      const title = captureText(request.body?.title)?.trim();
      const summary = captureText(request.body?.summary)?.trim();
      const input = request.body?.specReference;
      const reference = specReference(input);
      if (!title || !summary) return reply.code(400).send({ message: 'Enter an Initiative name and summary.' });
      if (input != null && input !== '' && !reference) {
        return reply.code(400).send({ message: referenceError });
      }
      const result = store.startInitiative(topicId, captureId, title, summary, reference, now().toISOString());
      if (!result) return reply.code(404).send({ message: 'Capture not found in this Topic.' });
      return reply.code(result.created ? 201 : 200).send(result.topic);
    },
  );

  app.post<{ Params: TopicParams; Body: { reference?: unknown } }>('/api/topics/:topicId/spec', topicWriteGuard(store), (request, reply) => {
    const reference = specReference(request.body?.reference);
    if (!reference) return reply.code(400).send({ message: referenceError });
    const result = store.linkInitiativeSpec(request.params.topicId, reference, now().toISOString());
    if (result.status === 'missing') return reply.code(404).send({ message: 'Initiative not found.' });
    if (result.status === 'conflict') return reply.code(409).send({ message: 'This Initiative already has a linked Spec.' });
    return result.topic;
  });

  app.post<{ Params: TopicParams }>('/api/topics/:topicId/spec/approve', topicWriteGuard(store), (request, reply) => {
    const result = store.approveInitiativeSpec(request.params.topicId, now().toISOString());
    if (result.status === 'missing') return reply.code(404).send({ message: 'Initiative not found.' });
    if (result.status === 'conflict') return reply.code(409).send({ message: 'Link a Spec before approving it.' });
    return result.topic;
  });

  app.get<{ Params: TopicParams }>('/api/topics/:topicId/spec', async (request, reply) => {
    const reference = store.getInitiative(request.params.topicId)?.spec?.reference;
    if (reference && !webReference.test(reference)) {
      try {
        const root = await realpath(repoPath(request.params.topicId));
        const file = await realpath(resolve(root, reference));
        const pathInRepo = relative(root, file);
        if (pathInRepo && !isAbsolute(pathInRepo) && pathInRepo !== '..' && !pathInRepo.startsWith('..' + sep) &&
            pathInRepo.toLowerCase().endsWith('.md') && (await stat(file)).isFile()) {
          return reply.header('X-Content-Type-Options', 'nosniff').type('text/plain; charset=utf-8').send(await readFile(file, 'utf8'));
        }
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
      }
    }
    return reply.code(404).send({ message: 'Spec file not found in the Initiative repo.' });
  });
}
