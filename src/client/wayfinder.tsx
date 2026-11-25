import { useEffect, useState, type FormEvent } from 'react';
import Markdown from 'react-markdown';
import type { WayfinderDocument, WayfinderRun } from '../domain/wayfinder.ts';
import { runStatuses, SessionLinks } from './ai-reports.tsx';

export function wayfinderPath(runId: string): string {
  return '/wayfinder/' + encodeURIComponent(runId);
}

export function WayfinderSession({ run }: { run: WayfinderRun }) {
  if (run.status === 'completed') return null;
  if (run.status === 'no-map') return <p className="muted">Wayfinder finished without a map.</p>;
  return (
    <>
      <p className="muted">{run.status === 'reference-unavailable' ? 'Wayfinder’s map reference is unavailable.' : runStatuses[run.status]}</p>
      {run.session && <SessionLinks session={run.session} />}
      <a href={wayfinderPath(run.id)}>Link a Wayfinder map</a>
    </>
  );
}

type DocumentResult = WayfinderDocument | { message: string; captureUrl?: string; canRelink?: boolean };

export function WayfinderScreen({ id, child, spec }: { id: string; child?: string; spec: boolean }) {
  const [document, setDocument] = useState<DocumentResult | null>(null);
  const [path, setPath] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const mapUrl = wayfinderPath(id);
  const api = '/api' + mapUrl;

  useEffect(() => {
    const controller = new AbortController();
    fetch(api + '/document' + (spec ? '?spec=1' : child ? '?child=' + encodeURIComponent(child) : ''), { signal: controller.signal })
      .then(response => response.json())
      .then(setDocument)
      .catch(() => {
        if (!controller.signal.aborted) setDocument({ message: 'Home couldn’t load this Wayfinder document.' });
      });
    return () => controller.abort();
  }, [api, child, spec]);

  async function relink(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const response = await fetch(api + '/relink', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: path.trim() }),
      });
      if (!response.ok) {
        const result: { message?: string } = await response.json();
        throw new Error(result.message || 'Home couldn’t link this map.');
      }
      window.location.replace(mapUrl);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Home couldn’t link this map.');
      setSaving(false);
    }
  }

  function trackerLink(href: string): string | null {
    if (href.startsWith('#')) return href;
    if ((child && href === '../map.md') || (spec && href === 'map.md')) return mapUrl;
    if (!child && !spec && href === 'spec.md') return mapUrl + '/spec';
    const ticket = /^(?:\.\/)?issues\/([0-9]{2,}-[\p{L}\p{N}_-]+\.md)$/u.exec(href)?.[1] ??
      (child ? /^(?:\.\/)?([0-9]{2,}-[\p{L}\p{N}_-]+\.md)$/u.exec(href)?.[1] : undefined);
    return ticket ? mapUrl + '/child/' + encodeURIComponent(ticket) : null;
  }

  if (!document) return <p role="status">Loading Wayfinder…</p>;
  return (
    <>
      {document.captureUrl && <a href={document.captureUrl}>Source Capture</a>}
      {(child || spec) && <p><a href={mapUrl}>Wayfinder map</a></p>}
      {!child && !spec && 'markdown' in document && document.hasSpec && (
        <p><a href={mapUrl + '/spec'}>Open Spec</a></p>
      )}
      {'markdown' in document ? (
        <article className="report">
          <Markdown skipHtml disallowedElements={['img']} components={{
            a: ({ href, children }) => {
              const link = href && trackerLink(href);
              return link ? <a href={link}>{children}</a> : <>{children}</>;
            },
          }}>{document.markdown}</Markdown>
        </article>
      ) : (
        <>
          <h1>Wayfinder map</h1>
          <p role="status">{document.message}</p>
          {document.canRelink && (
            <form onSubmit={relink}>
              <label htmlFor="wayfinder-map-path">Map path in the configured tracker</label>
              <input id="wayfinder-map-path" value={path} onChange={event => setPath(event.target.value)}
                placeholder=".scratch/effort/map.md" required />
              <button type="submit" disabled={saving}>Link map</button>
              {error && <p role="alert" className="error">{error}</p>}
            </form>
          )}
        </>
      )}
    </>
  );
}
