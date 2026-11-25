export function reportText(message: string | null, runId: string, agentId?: string, requireAgent = false): string | null {
  return reportResult(message, runId, agentId, requireAgent)?.reportMarkdown ?? null;
}

export function reportResult(message: string | null, runId: string, agentId?: string, requireAgent = false, kind = 'report') {
  if (!message || message.length > 128_000) return null;

  const trimmed = message.trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]+)\n```$/i.exec(trimmed);
  try {
    const result: unknown = JSON.parse(fenced?.[1] ?? trimmed);
    if (!result || typeof result !== 'object') return null;
    if (!('version' in result) || result.version !== 1) return null;
    if (!('runId' in result) || result.runId !== runId) return null;
    if (agentId && (requireAgent || 'agentId' in result) && !('agentId' in result && result.agentId === agentId)) return null;
    if (!('kind' in result) || result.kind !== kind) return null;
    if (!('reportMarkdown' in result) || typeof result.reportMarkdown !== 'string') return null;
    return result.reportMarkdown.trim() ? result as { reportMarkdown: string; tickets?: unknown } : null;
  } catch {
    return null;
  }
}
