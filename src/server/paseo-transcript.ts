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
    const collect = (page: TimelinePage) => {
      for (const { turnId, item, seqEnd, turnMetrics } of page.entries) {
        if (!turnId || (!turns.has(turnId) && (!recoverHistory || recoverHistory.has(turnId)))) continue;
        // Paseo stamps durable footer metrics when a live turn completes.
        if (recoverHistory && turnMetrics?.length) completed.add(turnId);
        const turn = messages.get(turnId) ?? {};
        if (item.type === 'assistant_message' && (!turn.assistant || turn.assistant.seq < seqEnd)) {
          turn.assistant = { seq: seqEnd, text: item.text };
          messages.set(turnId, turn);
        } else if (includeUser && item.type === 'user_message' && item.clientMessageId &&
            item.messageId === item.clientMessageId && (!turn.user || turn.user.seq < seqEnd)) {
          turn.user = { seq: seqEnd, text: item.text };
          messages.set(turnId, turn);
        }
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
          completed.clear();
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
      while ((recoverHistory || complete() < turns.size) && page.hasOlder && page.startCursor) {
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
    return new Map([...messages].filter(([turnId]) => turns.has(turnId) || completed.has(turnId))
      .sort(([, a], [, b]) => (a.user?.seq ?? a.assistant!.seq) - (b.user?.seq ?? b.assistant!.seq)));
  }
}
