import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const repository = dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

async function withHome(host: string | undefined, visit: (url: string) => Promise<void>) {
  const address = host || '127.0.0.1';
  const socket = createServer().listen(0, address);
  await once(socket, 'listening');
  const bound = socket.address();
  if (!bound || typeof bound === 'string') throw new Error('Could not reserve a Home test port');
  const { port } = bound;
  await new Promise<void>((resolve, reject) => {
    socket.close(error => error ? reject(error) : resolve());
  });

  const data = await mkdtemp(join(tmpdir(), 'home-listener-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('HOME_')));
  env.HOME_DATABASE_PATH = join(data, 'home.sqlite');
  env.HOME_PORT = String(port);
  if (host !== undefined) env.HOME_HOST = host;
  const url = `http://${address.includes(':') ? `[${address}]` : address}:${port}`;
  // npm start runs this command. Launch Node directly so cleanup stops the server on Windows.
  const server = spawn(process.execPath, ['src/server/main.ts'], {
    cwd: repository,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const closed = once(server, 'close');
  let output = '';
  server.stdout.on('data', chunk => { output += chunk; });
  server.stderr.on('data', chunk => { output += chunk; });
  try {
    await expect.poll(async () => (await fetch(url).catch(() => undefined))?.status, {
      message: `Home should answer on ${url}`,
    }).toBe(200);
    await visit(url);
  } catch (error) {
    await test.info().attach('Home startup output', { body: output, contentType: 'text/plain' });
    throw error;
  } finally {
    server.kill();
    await closed;
    await rm(data, { recursive: true, force: true });
  }
}

for (const [description, host] of [['unset', undefined], ['empty', '']] as const) {
  test(`listens only on 127.0.0.1 when the listening address is ${description}`, async ({ request }) => {
    await withHome(host, async url => {
      const response = await request.get(`${url}/capture`);
      expect(response.ok()).toBe(true);

      const otherLoopback = new URL('/capture', url);
      otherLoopback.hostname = '127.0.0.2';
      await expect(request.get(otherLoopback.href, { timeout: 2000 })).rejects.toThrow('ECONNREFUSED');
    });
  });
}

test('saves and reopens a Capture on the configured listening address and port', async ({ page }) => {
  await withHome('::1', async url => {
    const original = 'notice where the hall light falls';
    await page.goto(`${url}/capture`);
    await page.getByRole('textbox', { name: 'Your thought' }).fill(original);
    await page.getByRole('button', { name: 'Save Capture' }).click();
    await expect(page.getByRole('status')).toHaveText('Capture saved.');

    await page.goto(url);
    await page.getByRole('link', { name: 'Captures' }).click();
    await page.getByRole('link', { name: original }).click();
    await expect(page.getByTestId('original-capture')).toHaveText(original);
  });
});
