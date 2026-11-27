import { dirname, resolve } from 'node:path';
import { PaseoSdk } from './paseo-sdk.ts';
import { createApp } from './app.ts';
import { configureWebPush } from './web-push.ts';
import type { AiOptions } from './ai-runs.ts';

const databasePath = resolve(process.env.HOME_DATABASE_PATH ?? resolve('data', 'home.sqlite'));
const paseoEndpoint = process.env.HOME_PASEO_ENDPOINT ?? 'ws://127.0.0.1:6767/ws';
const draftEndpoint = process.env.HOME_PASEO_DRAFT_ENDPOINT;
const draftHostId = process.env.HOME_PASEO_DRAFT_HOST_ID;
const draftProjects = process.env.HOME_PASEO_DRAFT_PROJECTS;
const draftBrowserOrigin = process.env.HOME_PASEO_DRAFT_BROWSER_ORIGIN;
let draftHost: AiOptions['draftHost'];
if (draftEndpoint || draftHostId || draftProjects || draftBrowserOrigin) {
  if (!draftEndpoint || !draftHostId || !draftProjects || draftEndpoint === paseoEndpoint) {
    throw new Error('Configure the isolated Paseo draft endpoint, host ID, and project mapping together.');
  }
  const projects = JSON.parse(draftProjects) as NonNullable<AiOptions['draftHost']>['projects'];
  if (!projects || Array.isArray(projects) || typeof projects !== 'object' || !Object.keys(projects).length ||
      Object.values(projects).some(project => !project || typeof project.repository !== 'string' ||
        !/^(?:\/|[a-z]:[/\\])/i.test(project.repository) ||
        (project.projectId !== undefined && typeof project.projectId !== 'string'))) {
    throw new Error('Each isolated Paseo project needs an absolute checkout path on the draft host.');
  }
  const browser = draftBrowserOrigin ? URL.parse(draftBrowserOrigin) : null;
  if (draftBrowserOrigin && (!browser || !['http:', 'https:'].includes(browser.protocol) || browser.username ||
      browser.password || browser.pathname !== '/' || browser.search || browser.hash)) {
    throw new Error('Set the isolated Paseo draft browser origin to an HTTP or HTTPS origin.');
  }
  draftHost = { paseo: new PaseoSdk(draftEndpoint, draftHostId, process.env.HOME_PASEO_DRAFT_PASSWORD),
    ...(browser && { browser: { hostId: draftHostId, origin: browser.origin } }),
    projects: Object.fromEntries(Object.entries(projects).map(([path, project]) => [resolve(path), project])) };
}
const app = createApp({
  databasePath,
  repoPath: process.env.HOME_REPO_PATH,
  assetsPath: resolve('dist'),
  logger: true,
  reminders: configureWebPush(process.env),
  ai: {
    paseo: new PaseoSdk(paseoEndpoint),
    draftHost,
    repository: process.env.HOME_REPO_PATH ?? resolve('.'),
    initiativeProjects: process.env.HOME_INITIATIVE_PROJECTS ? JSON.parse(process.env.HOME_INITIATIVE_PROJECTS) : undefined,
    projectId: process.env.HOME_PASEO_PROJECT_ID,
    wayfinderTracker: process.env.HOME_WAYFINDER_TRACKER_PATH,
    model: process.env.HOME_PASEO_CODEX_MODEL,
    resultDirectory: resolve(dirname(databasePath), 'paseo-results'),
  },
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app.close().catch((error: unknown) => {
      app.log.error(error);
      process.exitCode = 1;
    });
  });
}

try {
  await app.listen({ host: process.env.HOME_HOST || '127.0.0.1', port: Number(process.env.HOME_PORT ?? 3030) });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
