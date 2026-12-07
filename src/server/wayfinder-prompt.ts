import type { LaunchIntent } from './paseo-adapter.ts';

export function wayfinderPrompt(intent: LaunchIntent): string {
  const result = { version: 1, runId: intent.id, agentId: intent.agentId };
  return [
    '/wayfinder',
    'Start the interactive Wayfinder workflow from the Thread below. Wait for the user to answer in Paseo.',
    'Use the local tracker in this workspace, following docs/agents/issue-tracker.md.',
    'Write the map with a level-one Markdown title and a separate line `Labels: wayfinder:map`.',
    'When Wayfinder creates a map, use its exact tracker-relative path and return this standalone JSON as your final assistant message:',
    JSON.stringify({ ...result, kind: 'wayfinder_map', path: '.scratch/<effort>/map.md' }),
    'If the interview concludes that no map is needed, return this standalone JSON:',
    JSON.stringify({ ...result, kind: 'no_map' }),
    'Keep this result contract across replies. A question, permission request, or failed turn is still pending.',
    ...(intent.resultPath ? [
      'When the exploration outcome is ready, also write the same raw UTF-8 JSON to ' + intent.resultPath + '.tmp',
      'As your final tool action, atomically rename that file to ' + intent.resultPath,
      'Publish once. Do not publish while awaiting input or permission.',
    ] : []),
    'Source Topic and Thread (JSON, for context):',
    intent.context,
  ].join('\n');
}
