import { useEffect, useState, type FormEvent } from 'react';
import Markdown from 'react-markdown';
import { childNamePattern, type WayfinderDocument, type WayfinderRun } from '../domain/wayfinder.ts';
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

type DocumentResult = WayfinderDocument | { message: string; source?: { url: string; kind: 'capture' | 'topic' }; canRelink?: boolean };

function trackerLink(href: string, mapUrl: string, page: 'map' | 'child' | 'spec'): string | null {
  if (href.startsWith('#')) return href;
  if (href === (page === 'child' ? '../map.md' : 'map.md') && page !== 'map') return mapUrl;
  if (href === 'spec.md' && page === 'map') return mapUrl + '/spec';
  const path = href.replace(/^\.\//, '');
  const ticket = path.startsWith('issues/') ? path.slice('issues/'.length) : path;
  if (!childNamePattern.test(ticket)) return null;
  if (ticket === path && page !== 'child') return null;
  return mapUrl + '/child/' + encodeURIComponent(ticket);
}

function SourceLink({ source }: { source?: { url: string; kind: 'capture' | 'topic' } }) {
  if (!source) return null;
  return <a href={source.url}>{source.kind === 'capture' ? 'Source Capture' : 'Source Topic'}</a>;
}

export function WayfinderScreen({ id, child, spec }: { id: string; child?: string; spec: boolean }) {
  const [document, setDocument] = useState<DocumentResult | null>(null);
  const [path, setPath] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const mapUrl = wayfinderPath(id);
  const api = '/api' + mapUrl;
  const page = child ? 'child' : spec ? 'spec' : 'map';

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

  if (!document) return <p role="status">Loading Wayfinder…</p>;
  return (
    <>
      <SourceLink source={document.source} />
      {(child || spec) && <p><a href={mapUrl}>Wayfinder map</a></p>}
      {!child && !spec && 'markdown' in document && document.hasSpec && (
        <p><a href={mapUrl + '/spec'}>Open Spec</a></p>
      )}
      {'markdown' in document ? (
        <article className="report">
          <Markdown skipHtml disallowedElements={['img']} components={{
            a: ({ href, children }) => {
              const link = href && trackerLink(href, mapUrl, page);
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
