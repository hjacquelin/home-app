# 02: Show each AI thinking run in the Thread

Status: ready-for-agent

Blocked by: None (can start immediately)

**What to build:** Read the progress and outcome of each thinking run in one Thread entry at its original start time.

- [ ] Starting a run shows a pending entry. Completion replaces its pending state with the full returned report inline. Failure displays the status in the same entry.
- [ ] A Reflection added during the run stays after the entry. Multiple runs retain start-time order even when they finish in reverse order.
- [ ] Previously recorded runs appear once each in the Thread, including after reload. Remove the duplicate above-Thread presentation and preserve existing Paseo links and proposal controls.
- [ ] Use the existing Playwright and Paseo fixture to verify pending, completed, failed, and historical entries, ordering, and persistence after reload.
