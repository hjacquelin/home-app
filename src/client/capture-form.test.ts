// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CaptureForm } from './capture-form.tsx';

let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

test('preserves related Capture wording on retry and allocates a new request ID after edits', async () => {
  const pending = Promise.withResolvers<Response>();
  const saved = { id: 'existing/topic' };
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  const send = vi.fn(async (_url: string, _init?: RequestInit) => Response.json(saved))
    .mockImplementationOnce(() => pending.promise)
    .mockResolvedValueOnce(Response.json({}, { status: 503 }));
  vi.stubGlobal('fetch', send);
  await act(async () => root.render(createElement(CaptureForm, { topicId: saved.id, onSaved, onCancel })));
  expect(container.querySelector('h1')?.textContent).toBe('Add a related Capture');
  const form = container.querySelector('form')!;
  const input = form.querySelector('textarea')!;
  const submit = form.querySelector<HTMLButtonElement>('[type=submit]')!;
  const cancel = form.querySelector<HTMLButtonElement>('[type=button]')!;
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  const enter = (value: string) => act(async () => {
    setValue.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const submitForm = () => act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  cancel.click();
  expect(onCancel).toHaveBeenCalledOnce();
  await enter(' \n ');
  expect(submit.disabled).toBe(true);
  await submitForm();
  expect(send).not.toHaveBeenCalled();

  const original = '  Write down what changed. ';
  await enter(original);
  await submitForm();
  expect(input.readOnly).toBe(true);
  expect(cancel.disabled).toBe(true);
  expect(submit.disabled).toBe(true);
  expect(submit.textContent).toBe('Saving…');
  await submitForm();
  expect(send).toHaveBeenCalledOnce();
  await act(async () => pending.resolve(Response.json({}, { status: 503 })));
  expect(onSaved).not.toHaveBeenCalled();
  expect(input.value).toBe(original);
  expect(input.readOnly).toBe(false);
  expect(container.querySelector('[role=alert]')?.textContent).toContain('Try again.');

  await submitForm();
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  await enter('  Write down when it changed. ');
  await submitForm();
  const [url, init] = send.mock.calls[2];
  const previous = JSON.parse(String(send.mock.calls[1][1]?.body));
  expect(url).toBe('/api/topics/existing%2Ftopic/captures');
  expect(init?.method).toBe('POST');
  const payload = JSON.parse(String(init?.body));
  expect(payload).toEqual({ text: input.value, requestId: expect.any(String) });
  expect(payload.requestId).not.toBe(previous.requestId);
  expect(onSaved).toHaveBeenCalledExactlyOnceWith(saved);
});
