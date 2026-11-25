import { defineConfig, devices } from '@playwright/test';

const chromePath = process.env.HOME_TEST_CHROME_PATH;

export default defineConfig({
  testDir: './e2e',
  use: {
    ...devices['Pixel 7'],
    launchOptions: chromePath ? { executablePath: chromePath } : undefined,
  },
});
