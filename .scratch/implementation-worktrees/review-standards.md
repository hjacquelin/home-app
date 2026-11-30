## Standards review of 6ed6c3c

### Documented rule violation

- **High — Deletion can race with recovery of an unfinished AI run.** `src/server/workflow-store.ts:308` exempts `unfinished` from the deletion gate. `src/server/ai-store.ts:248` still selects the latest unfinished run for recovery when its task remains open. An undispatched run can pass the recovery check and enter `await paseo.launch(launch)` at `src/server/ai-runs.ts:181` while its stored status is still `unfinished`. Deletion can then remove the run and enqueue workspace archival while launch is in flight. ADR 0002 (`docs/adr/0002-archive-paseo-workspaces-after-topic-deletion.md:3`) requires ongoing work to finish before deletion and workspace archival. Make the deletion gate account for active recovery and dispatch.

### Judgment calls

- **Possible Duplicated Code — AI context eligibility.** `src/server/ai-runs.ts:282` and `src/server/thinking.ts:36` both add `if (includedTopics.some(included => included.archivedAt !== null))` and the same 409 response after the same missing-Topic check. Share the eligibility check while preserving each caller’s ordering of context.
- **Possible Shotgun Surgery — Archive write policy.** `src/server/app.ts:55` applies the policy through `route?.startsWith('/api/topics/:topicId')` and a route exception list. `src/server/ai-runs.ts:224` and `src/server/wayfinder.ts:186` separately add `if (store.isTopicArchived(...)) return reply.code(409)...`. New mutation routes must account for URL shape or reproduce the policy. A shared write guard at the mutation boundary would reduce that coupling. Keep the ticket-drafting recheck after its asynchronous host calls.
