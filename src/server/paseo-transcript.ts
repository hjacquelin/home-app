import type { PaseoAgentHandle } from '@getpaseo/client';

type TimelinePage = Awaited<ReturnType<PaseoAgentHandle['timeline']['refetch']>>;
type Cursor = NonNullable<TimelinePage['endCursor']>;
type AssistantMessage = { seq: number; text: string };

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

  async finalMessages(turns: Set<string>): Promise<Map<string, AssistantMessage>> {
    if (!turns.size) return new Map();
    const generation = this.generation;
    const messages = new Map<string, AssistantMessage>();
    const valid = (page: TimelinePage) => !page.error && !page.gap && !page.staleCursor
      && page.agentId === this.agent.id && page.agent?.workspaceId === this.workspaceId;
    const collect = (page: TimelinePage) => {
      for (const { turnId, item, seqEnd } of page.entries) {
        if (!turnId || !turns.has(turnId) || item.type !== 'assistant_message') continue;
        const prior = messages.get(turnId);
        if (!prior || prior.seq < seqEnd) messages.set(turnId, { seq: seqEnd, text: item.text });
      }
    };

    let latest = this.cursor;
    if (latest) {
      let after: Cursor = latest;
      for (;;) {
        const page = await this.agent.timeline.refetch({ direction: 'after', cursor: after, projection: 'canonical', limit: 50 });
        if (!valid(page) || page.reset || page.epoch !== after.epoch) {
          latest = null;
          messages.clear();
          break;
        }
        collect(page);
        latest = page.endCursor ?? after;
        if (!page.hasNewer) break;
        if (latest.seq <= after.seq) return new Map();
        after = latest;
      }
    }

    // Cold starts and epoch changes need a tail read. A turn that straddles
    // the cursor may also need its complete page even after forward catch-up.
    if (!latest || messages.size < turns.size) {
      let page = await this.agent.timeline.refetch({ direction: 'tail', projection: 'canonical', wholeTurns: true, limit: 50 });
      if (!valid(page)) return new Map();
      if (latest?.epoch !== page.epoch) messages.clear();
      latest = page.endCursor;
      collect(page);
      while (messages.size < turns.size && page.hasOlder && page.startCursor) {
        const before = page.startCursor;
        page = await this.agent.timeline.refetch({
          direction: 'before', cursor: before, projection: 'canonical', wholeTurns: true, limit: 50,
        });
        if (!valid(page) || page.reset || page.epoch !== before.epoch || (page.startCursor?.seq ?? before.seq) >= before.seq) {
          return new Map();
        }
        collect(page);
      }
    }

    if (generation !== this.generation) return new Map();
    this.cursor = latest;
    return messages;
  }
}
