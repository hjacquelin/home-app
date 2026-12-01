import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { LaunchIntent } from './paseo-adapter.ts';
import { sameCheckout, trackerCheckout, trackerMarkdown, type TrackerCheckout } from './wayfinder-tracker.ts';

interface DraftTicket {
  filename: string;
  markdown: string;
}

export interface TicketProposal {
  revision: string;
  tickets: DraftTicket[];
}

export function implementationFolder(runId: string): string {
  return '.scratch/implementation-' + runId + '/issues';
}

export function localTicket(repository: string, runId: string, reference: string): string | null {
  const folder = implementationFolder(runId) + '/';
  if (!reference.startsWith(folder) || !/^\d{2,}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(reference.slice(folder.length))) return null;
  const checkout = trackerCheckout(repository);
  return checkout && (trackerMarkdown(checkout, reference)?.markdown ?? null);
}

export function localImplementationTracker(repository: string): TrackerCheckout | null {
  const checkout = trackerCheckout(repository);
  if (!checkout) return null;
  const instructions = trackerMarkdown(checkout, 'docs/agents/issue-tracker.md')?.markdown;
  return instructions && /^# Issue tracker: Local Markdown\s*$/mi.test(instructions) &&
    instructions.includes('.scratch/<feature-slug>/issues/<NN>-<slug>.md') ? checkout : null;
}

export function ticketProposal(message: string | null, launch: LaunchIntent, checkout: TrackerCheckout): TicketProposal | null {
  const result = proposalPayload(message, launch);
  if (!result) return null;
  const tickets: DraftTicket[] = [];
  const slugs = new Set<string>();
  for (const [index, ticket] of result.tickets.entries()) {
    const number = String(index + 1).padStart(2, '0');
    if (!ticket || ticket.number !== number || typeof ticket.slug !== 'string' || ticket.slug.length > 80 ||
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(ticket.slug) || slugs.has(ticket.slug) ||
        typeof ticket.markdown !== 'string' || ticket.markdown.length > 24_000) return null;
    const markdown: string = ticket.markdown.replaceAll('\r\n', '\n');
    if (!validTicketMarkdown(markdown, index)) return null;
    slugs.add(ticket.slug);
    tickets.push({ filename: number + '-' + ticket.slug + '.md', markdown });
  }
  const proposal = { revision: proposalRevision(checkout, tickets), tickets };
  if (result.approvalCommand !== undefined && result.approvalCommand !== ticketApprovalCommand(proposal)) return null;
  return proposal;
}

function proposalPayload(message: string | null, launch: LaunchIntent) {
  if (!message || message.length > 128_000) return null;
  let result;
  const payload = message.trim().replace(/^---[^\S\r\n]*\r?\n\s*/, '');
  try { result = JSON.parse(payload); } catch { return null; }
  if (result?.version !== 1 || result.runId !== launch.id || result.agentId !== launch.agentId ||
      result.kind !== 'ticket_proposal' || !Array.isArray(result.tickets) || !result.tickets.length || result.tickets.length > 99) return null;
  return { tickets: result.tickets, approvalCommand: result.approvalCommand as unknown };
}

function validTicketMarkdown(markdown: string, earlierTickets: number): boolean {
  const metadata = markdown.split(/^##\s/m, 1)[0];
  const statuses = [...metadata.matchAll(/^\*{0,2}Status:\*{0,2} *(.+)$/gm)];
  const dependencies = [...metadata.matchAll(/^\*{0,2}Blocked by:\*{0,2} *(.+)$/gm)];
  if (!/^# [^\n]+\n/.test(markdown) || statuses.length !== 1 || statuses[0][1].trim() !== 'ready-for-agent' ||
      dependencies.length !== 1) return false;
  const blocking = dependencies[0][1].trim();
  if (blocking === 'None') return true;
  const numbers = blocking.split(/, */);
  return new Set(numbers).size === numbers.length && numbers.every(value =>
    /^[0-9]{2}$/.test(value) && Number(value) >= 1 && Number(value) <= earlierTickets);
}

function proposalRevision(checkout: TrackerCheckout, tickets: DraftTicket[]): string {
  return createHash('sha256').update(JSON.stringify([checkout.root, checkout.identity, tickets])).digest('hex');
}

export function ticketApprovalCommand(proposal: TicketProposal): string {
  const payload = proposal.tickets.map(({ filename, markdown }) => [filename, markdown]);
  return 'Approve tickets ' + createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function publishTickets(checkout: TrackerCheckout, runId: string, proposal: TicketProposal): string[] {
  if (!sameCheckout(checkout) || proposalRevision(checkout, proposal.tickets) !== proposal.revision) {
    throw new Error('The configured tracker checkout changed.');
  }
  const relativeFolder = implementationFolder(runId);
  const folder = join(checkout.root, relativeFolder);
  const effort = dirname(folder);
  const scratch = dirname(effort);
  const references = proposal.tickets.map(ticket => relativeFolder + '/' + ticket.filename);
  // A completed filesystem write can be retried after a crash before the report commits.
  if (lstatSync(effort, { throwIfNoEntry: false })) {
    if (realpathSync.native(folder) !== folder || readdirSync(folder).length !== references.length ||
        references.some((reference, index) => trackerMarkdown(checkout, reference)?.markdown !== proposal.tickets[index].markdown)) {
      throw new Error('The implementation folder already exists with different contents.');
    }
    return references;
  }
  if (!lstatSync(scratch, { throwIfNoEntry: false })) mkdirSync(scratch);
  if (realpathSync.native(scratch) !== scratch) throw new Error('The tracker folder is a filesystem alias.');
  const staged = mkdtempSync(join(scratch, '.home-publish-'));
  mkdirSync(join(staged, 'issues'));
  for (const ticket of proposal.tickets) {
    writeFileSync(join(staged, 'issues', ticket.filename), ticket.markdown, { flag: 'wx', flush: true });
  }
  if (!sameCheckout(checkout) || realpathSync.native(scratch) !== scratch ||
      lstatSync(effort, { throwIfNoEntry: false })) throw new Error('The tracker changed during publication.');
  renameSync(staged, effort);
  return references;
}

export function ticketLink(reportId: string, reference: string, index: number) {
  const url = /^https:\/\//i.test(reference) ? URL.parse(reference) : null;
  return url && !url.username && !url.password
    ? { label: url.host + url.pathname, href: url.href }
    : { label: basename(reference), href: '/api/reports/' + encodeURIComponent(reportId) + '/tickets/' + index };
}

export function ticketDraftInstructions(intent: LaunchIntent): string[] {
  return [
    '/to-tickets ' + intent.ticketDraft!.specReference,
    'Use the approved Spec to draft implementation tickets in this conversation. Show the full proposal in Paseo.',
    'Review and revise the complete proposal in Paseo. Never write tickets to the tracker. Home alone publishes after approval.',
    'Show the user an approval command for the exact proposal: `Approve tickets <hash>`.',
    'Use a local tool to compute the lower-case SHA-256 hex hash of the UTF-8 bytes of compact JavaScript JSON.stringify for the array of [filename, markdown] pairs in ticket order. Filename is number + "-" + slug + ".md". Normalize CRLF to LF in markdown before hashing.',
    'Include the command in the approvalCommand field. The user must send that exact command as a standalone reply in Paseo. When they do, acknowledge their reply without proposing a new revision.',
    'For local Markdown use Status: ready-for-agent and Blocked by: None or comma-separated earlier ticket numbers. Number tickets consecutively from 01.',
    'Return only this JSON structure with the complete tickets in order. For revisions, return the complete updated proposal.',
    JSON.stringify({
      version: 1, kind: 'ticket_proposal', runId: intent.id, agentId: intent.agentId, approvalCommand: 'Approve tickets <hash>',
      tickets: [{ number: '01', slug: 'example', markdown: '# Title\n\nStatus: ready-for-agent\n\nBlocked by: None\n\n<ticket body>' }],
    }),
  ];
}
