import { resolve } from 'node:path';
import { test as playwright } from '@playwright/test';
import { createApp } from '../src/server/app.ts';
import { FakePaseo } from '../src/server/fake-paseo.ts';

export const test = playwright.extend<{ paseo: FakePaseo }>({
  paseo: async ({}, use) => { await use(new FakePaseo()); },
  baseURL: async ({ paseo }, use) => {
    const app = createApp({
      databasePath: ':memory:', assetsPath: resolve('dist'), ai: { paseo, repository: resolve('.') },
    });
    try {
      const url = await app.listen({ host: '127.0.0.1', port: 0 });
      await use(url);
    } finally {
      await app.close();
    }
  },
});
