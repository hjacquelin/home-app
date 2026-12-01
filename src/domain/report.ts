export function reportText(message: string | null, runId: string, agentId?: string, requireAgent = false): string | null {
  return reportResult(message, runId, agentId, requireAgent)?.reportMarkdown ?? null;
}

export function reportResult(message: string | null, runId: string, agentId?: string, requireAgent = false, kind = 'report') {
  if (!message || message.length > 128_000) return null;

  const trimmed = message.trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]+)\n```$/i.exec(trimmed);
  try {
    const parsed: unknown = JSON.parse(fenced?.[1] ?? trimmed);
    if (!parsed || typeof parsed !== 'object') return null;
    const result = parsed as Record<string, unknown>;
    if (result.version !== 1 || result.runId !== runId || result.kind !== kind) return null;
    if (!matchesReportAgent(result, agentId, requireAgent)) return null;
    const { reportMarkdown } = result;
    if (typeof reportMarkdown !== 'string' || !reportMarkdown.trim()) return null;
    return result as { reportMarkdown: string; tickets?: unknown };
  } catch {
    return null;
  }
}

function matchesReportAgent(result: Record<string, unknown>, agentId: string | undefined, requireAgent: boolean) {
  if (!agentId) return true;
  return result.agentId === agentId || (!requireAgent && !('agentId' in result));
}
