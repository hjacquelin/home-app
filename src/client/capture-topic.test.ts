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
let now: Date | undefined;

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
  now = undefined;
  server = createApp({
    databasePath: ':memory:',
    now: () => now ?? new Date(),
    ai: { paseo, repository: process.cwd() },
  });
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
  vi.useRealTimers();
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

function failNextRequest(path: string, method: string, message: string) {
  const fetchFromServer = fetch;
  let failed = false;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (failed || url !== path || (init?.method ?? 'GET') !== method) return fetchFromServer(url, init);
    failed = true;
    const response = Promise.resolve(Response.json({ message }, { status: 503 }));
    requests.push(response);
    return response;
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

test('preserves the Thread on archive and deletion failure and confirms each retry', async () => {
  const path = '/topics/' + (await capture()).json().id;
  await open(path);
  failNextRequest('/api' + path + '/archive', 'POST', 'Archive unavailable');
  await click('Archive');
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('Archive unavailable');
  expect(button('Rename').disabled).toBe(false);
  await click('Archive');
  expect(document.querySelector('.notice')?.textContent).toBe('Topic archived.');
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(findButton('Add to Topic')).toBeUndefined();
  expect(findButton('Make Active')).toBeUndefined();

  vi.stubGlobal('confirm', () => true);
  failNextRequest('/api' + path, 'DELETE', 'Deletion unavailable');
  await click('Delete permanently');
  expect(location.pathname).toBe(path);
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('Deletion unavailable');
  expect(thread()).toContain('Measure the gate');
  await click('Restore');
  expect(document.querySelector('.notice')?.textContent).toBe('Topic restored.');
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(button('Add to Topic').disabled).toBe(false);
});

test('lets the user retry marking a task done after the request fails', async () => {
  const path = '/topics/' + (await capture()).json().id;
  const response = await server.inject({
    method: 'POST', url: '/api' + path + '/tasks',
    payload: { text: 'Measure the hinges', owner: 'user', requestId: randomUUID() },
  });
  const task = response.json().thread.find((entry: { kind: string }) => entry.kind === 'task');
  await open(path);
  failNextRequest('/api' + path + '/tasks/' + task.id + '/complete', 'POST', 'Unavailable');
  await click('Mark done for Measure the hinges');
  expect(thread()).toContain('You · Open');
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('couldn’t confirm');
  await click('Mark done for Measure the hinges');
  expect(thread()).toContain('You · Done');
  expect(document.querySelector('.notice')?.textContent).toBe('Task marked done.');
  expect(document.querySelector('[role="alert"]')).toBeNull();
});

test('preserves the current title across cancelling, a blank edit, and a failed rename', async () => {
  const path = '/topics/' + (await capture()).json().id;
  await open(path);
  await click('Rename');
  await enter('#topic-edit', 'Garden gate');
  await click('Save name');
  await click('Rename');
  expect(document.querySelector<HTMLInputElement>('#topic-edit')?.value).toBe('Garden gate');
  await enter('#topic-edit', '   ');
  expect(button('Save name').disabled).toBe(true);
  await click('Cancel');
  expect(document.querySelector('h1')?.textContent).toBe('Garden gate');

  await click('Rename');
  await enter('#topic-edit', 'Side gate');
  failNextRequest('/api' + path, 'PATCH', 'Rename unavailable');
  await click('Save name');
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('confirm the save');
  expect(document.querySelector<HTMLInputElement>('#topic-edit')?.value).toBe('Side gate');
  await click('Save name');
  expect(document.querySelector('h1')?.textContent).toBe('Side gate');
  expect(thread()).toContain('Measure the gate');
});

test('starts a new save attempt when the user changes a task owner after a lost response', async () => {
  const path = '/topics/' + (await capture()).json().id;
  const fetchFromServer = fetch;
  let loseResponse = true;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url !== '/api' + path + '/tasks' || !loseResponse) return fetchFromServer(url, init);
    loseResponse = false;
    const response = respond(url, init).then(() => new Response(null, { status: 503 }));
    requests.push(response);
    return response;
  });
  await open(path);
  await add('Add a task');
  await enter('#topic-edit', 'Measure the hinges');
  expect(document.querySelector<HTMLSelectElement>('#task-owner')?.value).toBe('user');
  await click('Save task');
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('confirm the save');

  const owner = document.querySelector<HTMLSelectElement>('#task-owner')!;
  await act(() => {
    owner.value = 'ai';
    owner.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await click('Save task');
  const tasks = await server.inject('/api' + path);
  expect(tasks.json().thread.filter((entry: { kind: string }) => entry.kind === 'task')).toEqual([
    expect.objectContaining({ owner: 'user', text: 'Measure the hinges' }),
    expect.objectContaining({ owner: 'ai', text: 'Measure the hinges' }),
  ]);
  expect(document.querySelector('.notice')?.textContent).toBe('Task saved.');
});

test('counts only additions after the previous visit in the Topic resume summary', async () => {
  now = new Date('2026-11-01T10:00:00Z');
  const path = '/topics/' + (await capture()).json().id;
  const addNote = (text: string) => server.inject({
    method: 'POST', url: '/api' + path + '/notes',
    payload: { kind: 'reflection', text, requestId: randomUUID() },
  });
  now = new Date('2026-11-01T11:00:00Z');
  expect((await addNote('An earlier Reflection')).statusCode).toBe(201);
  now = new Date('2026-11-01T12:00:00Z');
  await open(path);
  expect(document.querySelector('.resume-summary')?.textContent).toContain('1 addition to this Topic.');
  await follow('/home');

  now = new Date('2026-11-01T13:00:00Z');
  expect((await addNote('A later Reflection')).statusCode).toBe(201);
  expect((await addNote('The latest Reflection')).statusCode).toBe(201);
  await follow('/library');
  await follow(path);
  expect(document.querySelector('.resume-summary')?.textContent).toContain('2 new entries since your last visit.');
  expect(document.querySelector('.resume-summary')?.textContent).toContain('Latest addition · Reflection');
  expect(thread()).toContain('An earlier Reflection');
  await follow('/home');
  await follow('/library');
  await follow(path);
  expect(document.querySelector('.resume-summary')?.textContent).toContain('No new entries since your last visit.');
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

test.each(['/', '/home'])('marks Home current at %s and clears it on a subpage', async path => {
  await open(path);
  const homeLink = document.querySelector('header a[href="/home"]');
  expect(homeLink?.getAttribute('aria-current')).toBe('page');
  await follow('/library');
  expect(homeLink?.hasAttribute('aria-current')).toBe(false);
  expect(document.querySelector('h1')?.textContent).toBe('Captures');
  await follow('/home');
  expect(homeLink?.getAttribute('aria-current')).toBe('page');
});

test('offers New Capture from Home and hides the link on the Capture form', async () => {
  await open('/home');
  await follow('/capture');
  expect(button('Save Capture').disabled).toBe(true);
  expect(document.querySelector('header a[href="/capture"]')).toBeNull();
  await follow('/home');
  expect(document.querySelector('header a[href="/capture"]')?.textContent).toBe('New Capture');
});

test.each(['/reports/example/extra', '/wayfinder/example/extra', '/usage-review/example/extra'])(
  'returns Home for the invalid linked path %s',
  async path => {
    await open(path);
    expect(document.querySelector('h1')?.textContent).toBe('Home');
  },
);

test.each([
  ['/wayfinder/run-42', '', 'Map'],
  ['/wayfinder/run-42/spec', '?spec=1', 'Spec'],
  ['/wayfinder/run-42/child/01-%C3%A9tude.md', '?child=01-%C3%A9tude.md', 'Child ticket'],
])('opens the requested Wayfinder document at %s', async (path, query, title) => {
  const fetchFromServer = fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url !== '/api/wayfinder/run-42/document' + query) return fetchFromServer(url, init);
    const response = Promise.resolve(Response.json({ markdown: '# ' + title, source: { url: '/topics/source#capture-one', kind: 'capture' } }));
    requests.push(response);
    return response;
  });

  await open(path);
  expect(document.querySelector('article h1')?.textContent).toBe(title);
  expect(document.querySelector('main a[href="/topics/source#capture-one"]')?.textContent).toBe('Source Capture');
  expect(Boolean(document.querySelector('main a[href="/wayfinder/run-42"]'))).toBe(Boolean(query));
});

test('shows Library loading until Captures arrive and offers the saved Topic', async () => {
  const path = '/topics/' + (await capture()).json().id;
  const fetchFromServer = fetch;
  const { promise: held, resolve: release } = Promise.withResolvers<void>();
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url !== '/api/library') return fetchFromServer(url, init);
    const response = held.then(() => respond(url, init));
    requests.push(response);
    return response;
  });
  history.replaceState(null, '', '/library');
  await act(() => root.render(createElement(App)));
  expect(document.querySelector('[role="status"]')?.textContent).toBe('Loading Captures…');
  expect(document.querySelector('main a[href="' + path + '"]')).toBeNull();
  await interact(() => release());
  expect(document.querySelector('[role="status"]')).toBeNull();
  expect(document.querySelector('main a[href="' + path + '"]')?.textContent).toContain('Measure the gate');
});

test('shows a completed report after polling the active Thread past a failed refresh', async () => {
  const path = '/topics/' + (await capture()).json().id;
  const added = await server.inject({
    method: 'POST', url: '/api' + path + '/tasks',
    payload: { text: 'Compare hinges', owner: 'ai', requestId: randomUUID() },
  });
  const task = added.json().thread.find((entry: { kind: string }) => entry.kind === 'task');
  const launch = await server.inject({ method: 'POST', url: '/api' + path + '/tasks/' + task.id + '/runs' });
  expect(launch.statusCode).toBe(202);
  const { id, agentId } = paseo.launches[0];
  paseo.emit(agentId, { status: 'awaiting-reply' });

  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await open(path);
  expect(thread()).toContain('AI · Open');
  expect(findButton('Run with AI')).toBeUndefined();
  failNextRequest('/api' + path, 'GET', 'Refresh unavailable');
  paseo.emit(agentId, {
    agentId, status: 'turn-ended', outcome: 'completed', turnId: 'report',
    finalMessage: JSON.stringify({ version: 1, runId: id, kind: 'report', reportMarkdown: 'Use brass.' }),
  });

  await interact(() => vi.advanceTimersByTime(2_000));
  expect(thread()).toContain('AI · Open');
  await interact(() => vi.advanceTimersByTime(2_000));
  expect(thread()).toContain('AI · Done');
  expect(document.querySelector('.resume-summary a[href="/reports/' + id + '/from-topic"]')?.textContent).toBe('Compare hinges');
});

test('follows the links between an Initiative and its source Topic', async () => {
  const saved = (await capture()).json();
  const path = '/topics/' + saved.id;
  const started = await server.inject({
    method: 'POST', url: '/api' + path + '/initiative',
    payload: { title: 'Repair the gate', summary: 'Replace the hinge', specReference: 'https://example.com/gate' },
  });
  const initiativePath = '/topics/' + started.json().id;
  await open(initiativePath);
  expect(document.querySelector('.timeline a[href="https://example.com/gate"]')?.textContent).toBe('Open Spec');
  await follow(path);
  expect(button('Start an Initiative').disabled).toBe(false);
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

test('adds an approved plan to the launching Thread', async () => {
  const saved = (await capture()).json();
  const path = '/topics/' + saved.id;
  const captureId = saved.captures[0].id;
  const started = await server.inject({
    method: 'POST', url: '/api' + path + '/thinking',
    payload: { requestId: randomUUID() },
  });
  expect(started.statusCode).toBe(202);
  const run = paseo.launches[0];
  paseo.emit(run.agentId, {
    agentId: run.agentId, status: 'turn-ended', outcome: 'completed', turnId: 'plan',
    finalMessage: JSON.stringify({ version: 1, runId: run.id, kind: 'plan', text: 'Measure the hinge first.' }),
  });
  await open(path);
  expect(document.querySelector('.timeline .plan')).toBeNull();
  expect(thread()).toContain('Measure the hinge first.');
  await click('Approve plan');
  expect(document.querySelector('.notice')?.textContent).toBe('Plan saved.');
  expect(document.querySelector('.timeline .plan')?.textContent).toContain('Measure the hinge first.');
  expect(document.querySelector('.timeline .plan a')).toBeNull();
});


test('opens Topic thinking from + Add and hides its launch while archived', async () => {
  const saved = (await capture()).json();
  const path = '/topics/' + saved.id;
  await open(path);
  await add('Think it through with AI');
  expect(document.querySelector('h1')?.textContent).toBe('Think it through with AI');
  expect(button('Start thinking with AI')).toBeDefined();
  await click('Cancel');
  await add('Think it through with AI');
  expect(document.querySelector('h1')?.textContent).toBe('Think it through with AI');
  await click('Cancel');
  await click('Archive');
  expect(findButton('Add to Topic')).toBeUndefined();
  expect(findButton('Think it through with AI')).toBeUndefined();
});
