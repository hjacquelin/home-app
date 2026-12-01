import type { PaseoAgentHandle } from '@getpaseo/client';

type TimelinePage = Awaited<ReturnType<PaseoAgentHandle['timeline']['refetch']>>;
type Cursor = NonNullable<TimelinePage['endCursor']>;
type Message = { seq: number; text: string };
type TurnMessages = { assistant?: Message; user?: Message };

export class PaseoTranscript {
  private readonly agent: PaseoAgentHandle;
  private readonly workspaceId: string;
  private cursor: Cursor | null = null;
  private generation = 0;

  constructor(agent: PaseoAgentHandle, workspaceId: string) {
    this.agent = agent;
    this.workspaceId = workspaceId;
  }

  reset() {
    this.cursor = null;
    this.generation++;
  }

  async finalMessages(turns: Set<string>, includeUser = false, recoverHistory?: Set<string>): Promise<Map<string, TurnMessages>> {
    if (!turns.size && !recoverHistory) return new Map();
    const generation = this.generation;
    const messages = new Map<string, TurnMessages>();
    const completed = new Set<string>();
    const valid = (page: TimelinePage) => !page.error && !page.gap && !page.staleCursor
      && page.agentId === this.agent.id && page.agent?.workspaceId === this.workspaceId;
    const collect = (page: TimelinePage) => collectMessages(page, turns, includeUser, messages, completed, recoverHistory);

    let latest = this.cursor ? await this.readNewer(this.cursor, valid, collect) : null;
    if (latest === false) return new Map();
    if (!latest) {
      messages.clear();
      completed.clear();
    }

    // Cold starts and epoch changes need a tail read. A turn that straddles
    // the cursor may also need its complete page even after forward catch-up.
    const complete = () => [...messages.values()].filter(turn => turn.assistant && (!includeUser || turn.user)).length;
    if (recoverHistory || !latest || complete() < turns.size) {
      let page = await this.agent.timeline.refetch({ direction: 'tail', projection: 'canonical', wholeTurns: true, limit: 50 });
      if (!valid(page)) return new Map();
      if (latest?.epoch !== page.epoch) {
        messages.clear();
        completed.clear();
      }
      latest = page.endCursor;
      collect(page);
      if (!await this.readOlder(page, valid, collect, () => Boolean(recoverHistory) || complete() < turns.size)) {
        return new Map();
      }
    }

    if (generation !== this.generation) return new Map();
    this.cursor = latest;
    return new Map([...messages].filter(([turnId]) => turns.has(turnId) || completed.has(turnId))
      .sort(([, a], [, b]) => (a.user?.seq ?? a.assistant!.seq) - (b.user?.seq ?? b.assistant!.seq)));
  }

  private async readNewer(
    after: Cursor, valid: (page: TimelinePage) => boolean, collect: (page: TimelinePage) => void,
  ): Promise<Cursor | null | false> {
    for (;;) {
      const page = await this.agent.timeline.refetch({ direction: 'after', cursor: after, projection: 'canonical', limit: 50 });
      if (!valid(page) || page.reset || page.epoch !== after.epoch) return null;
      collect(page);
      const latest = page.endCursor ?? after;
      if (!page.hasNewer) return latest;
      if (latest.seq <= after.seq) return false;
      after = latest;
    }
  }

  private async readOlder(
    page: TimelinePage, valid: (page: TimelinePage) => boolean,
    collect: (page: TimelinePage) => void, needsOlder: () => boolean,
  ): Promise<boolean> {
    while (needsOlder() && page.hasOlder && page.startCursor) {
      const before = page.startCursor;
      page = await this.agent.timeline.refetch({
        direction: 'before', cursor: before, projection: 'canonical', wholeTurns: true, limit: 50,
      });
      if (!valid(page) || page.reset || page.epoch !== before.epoch || (page.startCursor?.seq ?? before.seq) >= before.seq) {
        return false;
      }
      collect(page);
    }
    return true;
  }
}

function collectMessages(
  page: TimelinePage, turns: Set<string>, includeUser: boolean, messages: Map<string, TurnMessages>,
  completed: Set<string>, recoverHistory?: Set<string>,
) {
  for (const { turnId, item, seqEnd, turnMetrics } of page.entries) {
    if (!turnId || (!turns.has(turnId) && (!recoverHistory || recoverHistory.has(turnId)))) continue;
    // Paseo stamps durable footer metrics when a live turn completes.
    if (recoverHistory && turnMetrics?.length) completed.add(turnId);
    const message = transcriptMessage(item, includeUser);
    if (!message) continue;
    const { role, text } = message;
    const turn = messages.get(turnId) ?? {};
    const previous = turn[role];
    if (previous && !(previous.seq < seqEnd)) continue;
    turn[role] = { seq: seqEnd, text };
    messages.set(turnId, turn);
  }
}

function transcriptMessage(item: TimelinePage['entries'][number]['item'], includeUser: boolean):
  { role: keyof TurnMessages; text: string } | undefined {
  if (item.type === 'assistant_message') return { role: 'assistant', text: item.text };
  if (includeUser && item.type === 'user_message' && item.clientMessageId && item.messageId === item.clientMessageId) {
    return { role: 'user', text: item.text };
  }
}
