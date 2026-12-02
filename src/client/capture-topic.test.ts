// @vitest-environment jsdom

import { randomUUID } from 'node:crypto';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createApp } from '../server/app.ts';
import { FakePaseo } from '../server/fake-paseo.ts';
import { App } from './app.tsx';

let server: ReturnType<typeof createApp>;
let paseo: FakePaseo;
let root: ReturnType<typeof createRoot>;
let requests: Promise<Response>[];

async function respond(url: string, init?: RequestInit) {
  const request = new Request(new URL(url, window.location.href), init);
  const response = await server.inject({
    method: request.method as 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url,
    headers: Object.fromEntries(request.headers),
    payload: request.body ? await request.text() : undefined,
  });
  return new Response(response.statusCode === 204 ? null : response.body, {
    status: response.statusCode,
    headers: new Headers(response.headers as Record<string, string>),
  });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('scrollTo', vi.fn());
  paseo = new FakePaseo();
  server = createApp({ databasePath: ':memory:', ai: { paseo, repository: process.cwd() } });
  requests = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const response = respond(url, init);
    requests.push(response);
    return response;
  });
  root = createRoot(document.body.appendChild(document.createElement('div')));
});

afterEach(async () => {
  await act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  await server.close();
});

async function interact(action: () => void) {
  await act(action);
  while (requests.length > 0) {
    const pending = requests.splice(0);
    await act(async () => { await Promise.all(pending); });
  }
}

async function open(path: string) {
  history.replaceState(null, '', path);
  await interact(() => root.render(createElement(App)));
}

function findButton(name: string) {
  return Array.from(document.querySelectorAll('button'))
    .find(element => (element.getAttribute('aria-label') ?? element.textContent) === name);
}

function button(name: string) {
  const found = findButton(name);
  expect(found, name).toBeDefined();
  return found!;
}

async function click(name: string) {
  expect(button(name).disabled, name).toBe(false);
  await interact(() => button(name).click());
}

async function follow(href: string) {
  const link = document.querySelector<HTMLAnchorElement>('a[href="' + href + '"]');
  expect(link, href).not.toBeNull();
  await interact(() => link!.click());
}

async function enter(selector: string, text: string) {
  const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  const setValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!;
  await act(() => {
    setValue.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function add(name: string) {
  const dialog = document.querySelector<HTMLDialogElement>('.action-sheet')!;
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  await click('Add to Topic');
  expect(dialog.open).toBe(true);
  await click(name);
}

function thread() {
  return document.querySelector('[aria-label="Thread"]')?.textContent;
}

function capture(text = 'Measure the gate') {
  return server.inject({
    method: 'POST', url: '/api/captures', payload: { text, requestId: randomUUID() },
  });
}

test('saves an original Capture and opens its Thread without changing its wording', async () => {
  await open('/capture');
  expect(button('Save Capture').disabled).toBe(true);
  const wording = '  Moss at the gate?\nCheck after rain.  ';
  await enter('#thought', wording);
  await click('Save Capture');
  expect(location.pathname).toMatch(/^\/topics\//);
  expect(document.querySelector('[data-testid="original-capture"]')?.textContent).toBe(wording);
  expect(document.querySelector('.notice')?.textContent).toBe('Capture saved.');
  expect(document.querySelector('.resume-summary')?.textContent).toContain('No additions yet.');
});

test('renames a Topic and saves a Reflection and related Capture in its Thread', async () => {
  const saved = await capture();
  const path = '/topics/' + saved.json().id;
  await open(path);
  await click('Rename');
  await enter('#topic-edit', 'Garden gate');
  await click('Save name');
  expect(document.querySelector('h1')?.textContent).toBe('Garden gate');
  await add('Add a reflection');
  await enter('#topic-edit', 'Wait until the rain stops');
  await click('Save reflection');
  await add('Add a related Capture');
  await enter('#thought', 'Moss on the north side');
  await click('Save Capture');
  expect(thread()).toContain('Wait until the rain stops');
  expect(thread()).toContain('Moss on the north side');
  expect(document.querySelector('.resume-summary')?.textContent).toContain('2 additions to this Topic.');
  await follow('/home');
  await follow('/library');
  expect(document.querySelector('.library-results')?.textContent).toContain('Garden gate');
  await follow(path);
  expect(thread()).toContain('Measure the gate');
  expect(thread()).toContain('Moss on the north side');
});

// Report links use native browser navigation, which jsdom does not implement.
async function openReport(section: string, href: string, title: string) {
  const link = document.querySelector<HTMLAnchorElement>(section + ' a[href="' + href + '"]');
  expect(link?.textContent).toBe(title);
  await interact(() => {
    history.pushState(null, '', link!.href);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
}

test('keeps an Archived Topic readable through restore and requires confirmation for deletion', async () => {
  const saved = await capture();
  const path = '/topics/' + saved.json().id;
  await open(path);
  await click('Archive');
  expect(button('Rename').disabled).toBe(true);
  expect(thread()).toContain('Measure the gate');
  await follow('/home');
  await follow('/library');
  expect(document.querySelector('main')?.textContent).toContain('No Captures yet.');
  await follow('/home');
  await follow('/library/archived');
  expect(document.querySelector('h1')?.textContent).toBe('Archived');
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(document.querySelector('[role="status"]')).toBeNull();
  expect(document.querySelector('main')?.textContent).not.toContain('No Archived Topics.');
  await follow(path);
  await click('Restore');
  expect(button('Rename').disabled).toBe(false);
  expect(findButton('Delete permanently')).toBeUndefined();
  await follow('/home');
  await follow('/library/archived');
  expect(document.querySelector('main')?.textContent).toContain('No Archived Topics.');
  await follow('/home');
  await follow('/library');
  await follow(path);
  await click('Archive');
  vi.stubGlobal('confirm', () => false);
  await click('Delete permanently');
  expect(thread()).toContain('Measure the gate');
  vi.stubGlobal('confirm', () => true);
  await click('Delete permanently');
  expect(location.pathname).toBe('/library/archived');
  expect(document.querySelector('main')?.textContent).toContain('No Archived Topics.');
});

test('opens the next task from Home Focus and marks it done in the Thread', async () => {
  const saved = await capture();
  const path = '/topics/' + saved.json().id;
  await open(path);
  await click('Make Active');
  expect(button('Clear Active').disabled).toBe(false);
  await add('Add a task');
  await enter('#topic-edit', 'Measure the hinges');
  await click('Save task');
  const task = document.querySelector('.timeline .task')!;
  expect(findButton('Run with AI')).toBeUndefined();
  await follow('/home');
  expect(document.querySelector('.active-topic')?.textContent).toContain('Next task');
  await follow(path + '#' + task.id);
  expect(document.activeElement?.id).toBe(task.id);
  await click('Mark done for Measure the hinges');
  expect(thread()).toContain('You · Done');
  expect(findButton('Mark done for Measure the hinges')).toBeUndefined();
  await follow('/home');
  expect(document.querySelector('.active-topic')?.textContent).not.toContain('Next task');
});

test('opens a completed AI report from its Thread and returns there after review', async () => {
  const saved = await capture();
  const path = '/topics/' + saved.json().id;
  await open(path);
  await add('Add a task');
  await enter('#topic-edit', 'Compare hinges');
  const owner = document.querySelector<HTMLSelectElement>('#task-owner')!;
  await act(() => {
    owner.value = 'ai';
    owner.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await click('Save task');
  expect(thread()).toContain('AI · Open');
  await click('Run with AI');
  await click('Start AI task');
  expect(findButton('Run with AI')).toBeUndefined();
  const { id, agentId } = paseo.launches[0];
  paseo.emit(agentId, {
    agentId, status: 'turn-ended', outcome: 'completed', turnId: 'report',
    finalMessage: JSON.stringify({ version: 1, runId: id, kind: 'report', reportMarkdown: '**Use brass.**' }),
  });

  await follow('/home');
  await openReport('.review-queue', '/reports/' + id, 'Compare hinges');
  expect(document.querySelector('article strong')?.textContent).toBe('Use brass.');
  expect(document.querySelector('main a[href="/home"]')?.textContent).toBe('Back to Home');
  await follow('/home');
  await follow('/library');
  await follow(path);
  expect(thread()).toContain('AI · Done');
  expect(thread()).toContain('Awaiting review');
  expect(findButton('Mark done for Compare hinges')).toBeUndefined();
  await openReport('[aria-label="Thread"]', '/reports/' + id + '/from-topic', 'Compare hinges');
  expect(document.querySelector('article strong')?.textContent).toBe('Use brass.');
  expect(document.querySelector('main a[href="' + path + '"]')?.textContent).toBe('Back to Topic');
  await click('Mark as reviewed');
  expect(location.pathname).toBe(path);
  expect(thread()).toContain('Reviewed');
  await follow('/home');
  expect(document.querySelector('a[href="/reports/' + id + '"]')).toBeNull();
});

test('retries an unconfirmed Takeaway save without adding a duplicate to the Thread', async () => {
  const saved = await capture();
  const path = '/topics/' + saved.json().id;
  const fetchFromServer = fetch;
  const { promise: saveResponse, resolve: releaseSave } = Promise.withResolvers<void>();
  let loseResponse = true;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api' + path + '/notes' && init?.method === 'POST' && loseResponse) {
      loseResponse = false;
      const response = respond(url, init).then(async () => {
        await saveResponse;
        return new Response(null, { status: 503 });
      });
      requests.push(response);
      return response;
    }
    return fetchFromServer(url, init);
  });
  await open(path);
  await add('Save a takeaway');
  expect(button('Save takeaway').disabled).toBe(true);
  expect(document.querySelector('[role="alert"]')).toBeNull();
  const wording = 'Brass lasts longer outdoors.';
  await enter('#topic-edit', wording);
  await act(() => button('Save takeaway').click());
  expect(button('Saving…').disabled).toBe(true);
  expect(button('Cancel').disabled).toBe(true);
  await interact(() => releaseSave());
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('Try again.');
  expect(document.querySelector<HTMLTextAreaElement>('#topic-edit')?.value).toBe(wording);
  await click('Save takeaway');
  expect(document.querySelector('.notice')?.textContent).toBe('Takeaway saved.');
  expect(thread()?.split(wording)).toHaveLength(2);
});

test('shows a load error when a Topic is missing', async () => {
  await open('/topics/' + randomUUID());
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('Home couldn’t load this Topic.');
  expect(thread()).toBeUndefined();
});

test('returns Home for an unrecognized path beneath a Topic URL', async () => {
  const saved = await capture();
  await open('/topics/' + saved.json().id + '/details');
  expect(document.querySelector('h1')?.textContent).toBe('Home');
  expect(thread()).toBeUndefined();
});

test('follows the links between an Initiative and its source Capture', async () => {
  const saved = (await capture()).json();
  const path = '/topics/' + saved.id;
  const captureId = saved.captures[0].id;
  const started = await server.inject({
    method: 'POST', url: '/api' + path + '/captures/' + captureId + '/initiative',
    payload: { title: 'Repair the gate', summary: 'Replace the hinge', specReference: 'https://example.com/gate' },
  });
  const initiativePath = '/topics/' + started.json().id;
  await open(initiativePath);
  expect(document.querySelector('.timeline a[href="https://example.com/gate"]')?.textContent).toBe('Open Spec');
  await follow(path + '#capture-' + captureId);
  expect(document.activeElement?.id).toBe('capture-' + captureId);
  expect(button('Start an Initiative').disabled).toBe(true);
  await follow(initiativePath);
  expect(document.querySelector('h1')?.textContent).toBe('Repair the gate');
});

test('leaves modified clicks to the browser and responds to history navigation', async () => {
  await open('/');
  const link = document.querySelector<HTMLAnchorElement>('a[href="/library"]')!;
  const preventNavigation = (event: Event) => event.preventDefault();
  for (const modifier of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
    document.addEventListener('click', preventNavigation, { once: true });
    await interact(() => {
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...modifier }));
    });
    expect(location.pathname).toBe('/');
  }
  await follow('/library');
  expect(document.querySelector('main')?.textContent).toContain('No Captures yet.');
  await interact(() => {
    history.replaceState(null, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(document.querySelector('h1')?.textContent).toBe('Home');
});

test('adds an approved plan to the Thread with a link back to its Capture', async () => {
  const saved = (await capture()).json();
  const path = '/topics/' + saved.id;
  const captureId = saved.captures[0].id;
  const started = await server.inject({
    method: 'POST', url: '/api' + path + '/captures/' + captureId + '/thinking',
    payload: { requestId: randomUUID() },
  });
  expect(started.statusCode).toBe(202);
  const run = paseo.launches[0];
  paseo.emit(run.agentId, {
    agentId: run.agentId, status: 'turn-ended', outcome: 'completed', turnId: 'plan',
    finalMessage: JSON.stringify({ version: 1, runId: run.id, kind: 'plan', text: 'Measure the hinge first.' }),
  });
  await open(path);
  expect(thread()).not.toContain('Measure the hinge first.');
  await click('Approve plan');
  expect(document.querySelector('.notice')?.textContent).toBe('Plan saved.');
  expect(thread()).toContain('Measure the hinge first.');
  expect(document.querySelector('.timeline .plan a')?.getAttribute('href')).toBe('#capture-' + captureId);
});
