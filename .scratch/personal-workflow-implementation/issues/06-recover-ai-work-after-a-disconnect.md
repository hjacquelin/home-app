# 06: Recover AI work after a disconnect

**What to build:** Find completed work after Home reconnects, including a run whose launch response was lost.

**Blocked by:** 05 Run an AI task and review its report

**Status:** resolved

- [x] Correlate launch retries with the persisted run and reconcile transcript history and live events on reconnect or restart. Verify recovery after a lost launch response on the intended Paseo host.
- [x] On the intended host, run the two-turn scenario from the research. Pause for input, finish while Home is disconnected, send a harmless follow-up, and replay recovery twice. Verify one report, one completed task, and one review item.
- [x] If transcript recovery cannot establish success in the host check, use an app-designated result file atomically published as the final action. Validate its run ID, expected agent association, and payload, and verify replay is idempotent.
- [x] Leave tasks open if permission or input is pending, the turn is canceled, completion is ambiguous, or the final report is missing or invalid. Exercise these cases and restart replay with the fake Paseo adapter.

[Source spec](../../personal-workflow/spec.md)

## Comments

### Integration verification

Live lost-response and two-restart recovery passed. Permission and cancellation verified with fake Paseo; live checks pending.

### Live acceptance

The user confirmed that Paseo displayed a permission prompt and sent a Windows notification. While the prompt was pending, Home displayed **Awaiting permission in Paseo** with no report in the review queue. The session links worked. After the user declined the request, the agent reported the decline and Home queued that outcome for review.

In a separate run, the user canceled the turn in Paseo. Home kept the task **Open**, displayed **AI run unfinished**, and offered **Run with AI** again.
