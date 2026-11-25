import { dirname, resolve } from 'node:path';
import { PaseoSdk } from './paseo-sdk.ts';
import { createApp } from './app.ts';
import { configureWebPush } from './web-push.ts';

const databasePath = resolve(process.env.HOME_DATABASE_PATH ?? resolve('data', 'home.sqlite'));
const app = createApp({
  databasePath,
  repoPath: process.env.HOME_REPO_PATH,
  assetsPath: resolve('dist'),
  logger: true,
  reminders: configureWebPush(process.env),
  ai: {
    paseo: new PaseoSdk(process.env.HOME_PASEO_ENDPOINT ?? 'ws://127.0.0.1:6767/ws'),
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
  await app.listen({ host: process.env.HOME_HOST ?? '127.0.0.1', port: Number(process.env.HOME_PORT ?? 3030) });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
