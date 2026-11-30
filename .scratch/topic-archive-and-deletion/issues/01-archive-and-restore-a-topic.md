# 01: Archive and restore a Topic

**What to build:** Let users set aside a Topic from its Thread, read it in the Archived view, and restore it when they want to work on it again.

**Blocked by:** None (can start immediately)

**Status:** resolved

Parent spec: [Archive, restore, and permanently delete a Topic](../spec.md)

- [x] Existing Topics start unarchived. Archive moves a Topic out of the regular Library and Home views and clears its Active selection if selected.
- [x] The Archived view and existing links open the same Topic and its readable Thread. Users can follow links and restore the Topic.
- [x] The UI disables edits and starts of new work on the Archived Topic. The Home API rejects those actions from stale clients.
- [x] Work started before archival can finish or recover and save its results while the Topic is archived.
- [x] Restore returns the Topic to normal views and enables editing without selecting it as Active.
- [x] Browser coverage verifies Archive, Archived view discovery, read-only access, and Restore. Home API coverage verifies the mutation guards and existing work completion.

## Comments

Implemented in d1427a9 and verified on integration commit 94dca04. Archive and Restore, read-only Thread access, Active selection, and work already in progress.
