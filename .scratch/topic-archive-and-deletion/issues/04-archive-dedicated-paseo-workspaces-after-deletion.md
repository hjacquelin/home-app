# 04: Archive dedicated Paseo workspaces after deletion

**What to build:** Enable permanent deletion for Topics with dedicated Paseo workspaces. Home shows pending cleanup and archives those workspaces after the deletion commits.

**Blocked by:** 03 — Permanently delete an Archived Topic in Home

**Status:** resolved

Parent spec: [Archive, restore, and permanently delete a Topic](../spec.md)

- [x] Archive and Restore in Home leave Paseo workspaces available.
- [x] Permanent deletion records pending archival atomically with the deletion. Cleanup identifies workspaces by host and workspace ID and includes the regular Topic workspace and dedicated run workspaces whose exclusive ownership Home can establish.
- [x] Workspaces with surviving references or uncertain ownership are preserved.
- [x] Home removes the Topic even if Paseo is offline or returns an error. Pending cleanup is visible after deletion and clears when cleanup succeeds.
- [x] Cleanup retries across failures and restarts. Retrying after Paseo already archived a workspace is safe.
- [x] Home API integration tests with fake Paseo verify eligible and preserved workspaces, failure and restart recovery, repeat attempts, and pending status. Browser coverage verifies the pending cleanup state.

## Comments

Implemented in 749f787 and verified on integration commit 94dca04. Durable workspace archival, surviving references, retry after restart, and visible pending cleanup.
