import type { Library, Topic } from '../domain/workflow.ts';

async function readJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error('Home request failed (' + response.status + ')');
  return response.json() as Promise<T>;
}

export const getLibrary = (signal: AbortSignal) => readJson<Library>('/api/library', { signal });

export const getTopic = (id: string, signal: AbortSignal) =>
  readJson<Topic>('/api/topics/' + encodeURIComponent(id), { signal });

export const saveCapture = (text: string, requestId: string) =>
  readJson<Topic>('/api/captures', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, requestId }),
  });

export async function recordTopicRevisit(id: string): Promise<void> {
  await fetch('/api/topics/' + encodeURIComponent(id) + '/revisit', {
    method: 'POST',
    keepalive: true,
  });
}
