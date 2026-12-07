# 02: Show each AI thinking run in the Thread

Status: resolved

Blocked by: None (can start immediately)

**What to build:** Read the progress and outcome of each thinking run in one Thread entry at its original start time.

- [x] Starting a run shows a pending entry. Completion replaces its pending state with the full returned report inline. Failure displays the status in the same entry.
- [x] A Reflection added during the run stays after the entry. Multiple runs retain start-time order even when they finish in reverse order.
- [x] Previously recorded runs appear once each in the Thread, including after reload. Remove the duplicate above-Thread presentation and preserve existing Paseo links and proposal controls.
- [x] Use the existing Playwright and Paseo fixture to verify pending, completed, failed, and historical entries, ordering, and persistence after reload.

## Comments

- 2026-12-07: Legacy start-time recovery investigated. No historical revision of
  thinking_sessions persisted a start/created timestamp (only decided_at), and the
  persisted launch context (RunIntent/context JSON) carries no start time either, so
  exact timestamps are not recoverable for pre-existing runs. New runs record the exact
  start time via begin(startedAt). The migration stamps recovered rows with the
  migration time (ISO format, insertion order preserved). The display fallback for
  runs without a real timestamp is deferred pending a user decision; not resolving
  this ticket yet.
- 2026-12-07: User approved the fallback: group older runs lacking recoverable
  start times as “Earlier runs · start time unknown”, preserving recorded
  sequence. Implemented: recovered rows keep created_at NULL through the
  migration; the Thread sorts undated runs ahead of dated entries in recorded
  order and heads the group with “Earlier runs · start time unknown”; undated
  entries carry no timestamp and the resume summary no longer renders a date
  for them. The earlier migration-time stamping was removed.

## Answer

Verified pending, completed, failed, and historical entries, start-time order,
and persistence after reload with the Playwright/Paseo fixture (thinking browser
spec, including the start-order/reload scenario); approval links and actions
still resolve after reload and each report stays visible once. The pre-upgrade
database path is covered by the server migration tests (legacy schema rebuild
and column-drop recovery), since the browser fixture uses a fresh in-memory
database. Dated entries remain chronological. Verified on integration commit
`c2e8ab6`.
