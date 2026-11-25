import { resolve } from 'node:path';
import { test as playwright } from '@playwright/test';
import { createApp } from '../src/server/app.ts';

export const test = playwright.extend({
  baseURL: async ({}, use) => {
    const app = createApp({ databasePath: ':memory:', assetsPath: resolve('dist') });
    try {
      const url = await app.listen({ host: '127.0.0.1', port: 0 });
      await use(url);
    } finally {
      await app.close();
    }
  },
});
