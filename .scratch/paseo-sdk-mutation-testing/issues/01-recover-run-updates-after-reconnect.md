# 01: Recover run updates after reconnect

**What to build:** Verify that Home recovers completed AI work when Paseo reconnects and keeps the run status accurate as live events arrive.

**Blocked by:** None (can start immediately).

**Status:** resolved

- [x] Exercise the real Home adapter in Vitest with a fake Paseo SDK client and deterministic control over timeline events and transcript responses.
- [x] Verify that a restored subscription replays a completed turn with the correct agent and turn IDs and ignores stale reconciliation results.
- [x] Verify that permission requests show as awaiting permission and cancellation reports an unfinished outcome without publishing a successful report.
- [x] Verify that unsubscribing stops updates, including from reconciliation already in progress.

## Comments

Vitest verified replay from durable transcript evidence, stale snapshot rejection, permission and cancellation events, and unsubscribe during reconciliation.
