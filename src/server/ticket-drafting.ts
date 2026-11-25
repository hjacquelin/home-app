import { readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { reportResult } from '../domain/report.ts';
import type { LaunchIntent } from './paseo-adapter.ts';

export function implementationFolder(runId: string): string {
  return '.scratch/implementation-' + runId + '/issues';
}

export function localTicket(repository: string, runId: string, reference: string): string | null {
  const folder = implementationFolder(runId) + '/';
  if (!reference.startsWith(folder) || !/^\d{2,}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(reference.slice(folder.length))) return null;
  try {
    const path = resolve(realpathSync(repository), reference);
    if (realpathSync(path) !== path || !statSync(path).isFile()) return null;
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

function webTicket(reference: string): URL | null {
  if (!/^https:\/\//i.test(reference) || /[\s\\]/u.test(reference)) return null;
  const url = URL.parse(reference);
  return url && !url.username && !url.password ? url : null;
}

export function ticketDraftResult(message: string | null, launch: LaunchIntent) {
  if (!launch.ticketDraft) return null;
  const result = reportResult(message, launch.id, launch.agentId, true, 'published_tickets');
  if (!result || !('tickets' in result) || !Array.isArray(result.tickets) || !result.tickets.length) return null;
  const tickets = new Set<string>();
  for (const reference of result.tickets) {
    if (typeof reference !== 'string') return null;
    const url = webTicket(reference);
    if (!url && localTicket(launch.ticketDraft.repository, launch.id, reference) === null) return null;
    tickets.add(url?.href ?? reference);
  }
  return { text: result.reportMarkdown, tickets: [...tickets] };
}

export function ticketLink(reportId: string, reference: string, index: number) {
  const url = webTicket(reference);
  return url
    ? { label: url.host + url.pathname, href: url.href }
    : { label: basename(reference), href: '/api/reports/' + encodeURIComponent(reportId) + '/tickets/' + index };
}

export function ticketDraftInstructions(intent: LaunchIntent): string[] {
  const draft = intent.ticketDraft!;
  return [
    '/to-tickets ' + draft.specReference,
    'The reference on the first line is the approved Spec. Read it as input. Approval of the Spec only authorizes drafting.',
    'Use the tracker configured for this Paseo workspace repository: ' + draft.repository,
    'If tracker setup is missing, run the interactive setup with the user first. Use the selected repo and ask before configuring any external tracker.',
    'Present the numbered proposal and blocking edges in Paseo. End the turn and wait for a later user message explicitly approving that proposal for publication. A reply with edits or questions requires another review. Publish only the approved tickets.',
    'For a local Markdown tracker use this dedicated implementation folder: ' + implementationFolder(intent.id),
    'Do not use any Wayfinder map, decision ticket directory, or existing effort folder for implementation tickets.',
    'Only after approved publication, deliver the final report with exact tracker-relative paths or HTTPS issue URLs for the published tickets.',
  ];
}
