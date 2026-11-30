# 02: Keep Archived Topics out of new AI context

**What to build:** Keep Topics that users set aside out of new AI context selections until they restore them.

**Blocked by:** 01 — Archive and restore a Topic

**Status:** resolved

Parent spec: [Archive, restore, and permanently delete a Topic](../spec.md)

- [x] Archived Topics are absent from context pickers for new AI work.
- [x] The Home API rejects an archived context selection submitted from a stale client.
- [x] Existing runs can finish with the context they already selected. Existing reports retain their saved content.
- [x] A restored Topic is selectable as context again.
- [x] Browser and Home API tests exercise picker visibility, stale submissions, and selection after restoration.

## Comments

Implemented in 9861be8 and verified on integration commit 94dca04. AI context picker, stale selections, and eligibility after Restore.
