# 02: Show each AI thinking run in the Thread

Status: ready-for-agent

Blocked by: None (can start immediately)

**What to build:** Read the progress and outcome of each thinking run in one Thread entry at its original start time.

- [ ] Starting a run shows a pending entry. Completion replaces its pending state with the full returned report inline. Failure displays the status in the same entry.
- [ ] A Reflection added during the run stays after the entry. Multiple runs retain start-time order even when they finish in reverse order.
- [ ] Previously recorded runs appear once each in the Thread, including after reload. Remove the duplicate above-Thread presentation and preserve existing Paseo links and proposal controls.
- [ ] Use the existing Playwright and Paseo fixture to verify pending, completed, failed, and historical entries, ordering, and persistence after reload.

## Comments

- 2026-12-07: Legacy start-time recovery investigated. No historical revision of
  thinking_sessions persisted a start/created timestamp (only decided_at), and the
  persisted launch context (RunIntent/context JSON) carries no start time either, so
  exact timestamps are not recoverable for pre-existing runs. New runs record the exact
  start time via begin(startedAt). The migration stamps recovered rows with the
  migration time (ISO format, insertion order preserved). The display fallback for
  runs without a real timestamp is deferred pending a user decision; not resolving
  this ticket yet.
