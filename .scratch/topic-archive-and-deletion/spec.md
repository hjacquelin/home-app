# Archive, restore, and permanently delete a Topic

Status: resolved

## Problem Statement

I can create and revisit Topics in Home, but I have no way to set aside a Topic I no longer need or permanently remove material I no longer want to keep. Removing a Topic also needs to account for work in progress, separate Initiatives, and the Paseo workspaces Home created for it.

## Solution

Add a reversible Archive action and a dedicated Archived view. I can still read an Archived Topic and restore it to resume editing or use it as AI context. When the Topic's work has finished, I can confirm permanent deletion. Home removes the Topic's own material, preserves separately owned work, and schedules archival of the Topic's exclusive Paseo workspaces.

## User Stories

1. As a Home user, I want to archive a Topic, so that I can set it aside and recover it later.
2. As a Home user, I want Archived Topics removed from the regular Library, so that I can find Topics I still use.
3. As a Home user, I want Archived Topics removed from the usual Home views, so that they stop appearing in my day-to-day workflow.
4. As a Home user, I want archiving an Active Topic to clear the selection, so that Home reflects my current focus.
5. As a Home user, I want an Archived view, so that I can find Topics I set aside.
6. As a Home user, I want to open an Archived Topic from the Archived view or an existing link, so that I can read its Thread and follow its links.
7. As a Home user, I want an Archived Topic to require restoration before edits or new work, so that its Thread stays available as I left it while existing work finishes.
8. As a Home user, I want Archived Topics excluded from new AI context selection, so that archived material stays out of new runs until I restore it.
9. As a Home user, I want archiving to take effect while work is running, so that I can set the Topic aside immediately.
10. As a Home user, I want existing work to finish while the Topic is archived, so that I can still read the result.
11. As a Home user, I want to restore an Archived Topic, so that it returns to the regular Library and I can edit it and use it in new work again.
12. As a Home user, I want restoration to leave my Active selection alone, so that my current focus stays where I set it.
13. As a Home user, I want to see why permanent deletion is unavailable while work is still running, so that I know when I can proceed.
14. As a Home user, I want Delete permanently available only for an Archived Topic, so that I can choose reversible archival first.
15. As a Home user, I want a confirmation that describes what permanent deletion removes, so that I can decide before losing the Topic and its material.
16. As a Home user, I want permanent deletion to remove the Topic and its own Thread material, so that old links and Home views no longer expose it.
17. As a Home user, I want an Initiative started from a deleted Capture to survive with its link to that Capture removed, so that I can continue the separate body of work.
18. As a Home user, I want deleting an Initiative's own Topic to remove that Initiative and preserve its source Capture, so that each Topic's material is handled according to where it belongs.
19. As a Home user, I want existing reports owned by other Topics preserved even if they contain copied context, so that I can keep using those reports.
20. As a Home user, I want my Topic's dedicated Paseo workspaces to stay available during reversible archival, so that existing work can finish and I can restore the Topic.
21. As a Home user, I want Home to archive the deleted Topic's dedicated Paseo workspaces, so that I do not have to track them down after deletion.
22. As a Home user, I want Home to preserve workspaces referenced by surviving Topics or whose ownership is uncertain, so that deleting one Topic does not disrupt unrelated work.
23. As a Home user, I want Home deletion to succeed when Paseo is unavailable, so that I can finish the action without waiting for the integration.
24. As a Home user, I want pending Paseo cleanup to be visible and retried after failure or restart, so that I can tell what still needs to happen.

## Implementation Decisions

- Extend the existing Topic API, Thread controls, Library, and Home views with the archive lifecycle. Existing Topics start as unarchived. Keep one Topic identity across archival and restoration so existing links can still open the Thread.
- Enforce archived-state rules in Home's API as well as the UI. Suppress user edits and new work, exclude Archived Topics from new AI context selection, and allow existing run completion and recovery to persist results.
- Clear the Topic's Active selection on archival. Restore normal visibility and editing without automatically making the restored Topic Active.
- Offer Restore and Delete permanently on the Archived Topic. Require confirmation in the UI and enforce the archived state and absence of unfinished work at the API boundary. Apply these checks consistently when updates or completion callbacks race with lifecycle requests.
- Remove the Topic, its owned Thread records and reports, and live references to removed material. Preserve reports owned by other Topics and their saved content. Allow an Initiative to survive and render normally after its source Capture link is removed. When its own Topic is deleted, remove the Initiative and its links while preserving the source Capture if it belongs to a surviving Topic.
- Follow ADR 0002. At permanent deletion, record pending Paseo archival in the same transaction as the Home data changes. Identify workspaces by host and workspace ID. Include the Topic's regular workspace and dedicated run workspaces whose exclusive ownership Home can establish. Exclude workspaces with surviving references and those with uncertain ownership.
- Run Paseo archival after deletion commits. Make retries safe if the previous attempt already archived the workspace or Home restarted before recording success. Surface pending cleanup even though the Topic has been deleted.

## Testing Decisions

- Use the browser and Home's HTTP API as the test entry points. Assert visible behavior, API responses, and effects observed at the existing fake Paseo boundary. Keep tests independent of private helpers and database layout.
- Extend the Topic browser scenarios to cover Archive, Archived view discovery, read-only Thread access, restoration, and confirmed permanent deletion. Verify the resulting visibility and Active selection through normal navigation.
- Use Home API integration tests for Topic lifecycle guards, existing run completion and eligibility to delete, AI context eligibility, detaching a surviving Initiative, deleting an Initiative's own Topic, and preserving another Topic's reports. Include an existing pre-archive Topic and direct access through existing links.
- Use the existing API and fake Paseo recovery patterns to exercise dedicated versus surviving workspace references, transient archival failure, restart, and repeat cleanup attempts. Verify that the Topic is gone while cleanup is pending and that successful retry clears the pending state. Prior art includes the Topic browser tests, Initiative API tests, and AI recovery tests.

## Out of Scope

- Recovering a permanently deleted Topic or adding automatic Archive expiry.
- Erasing copied material in reports owned by other Topics or rewriting backups.
- Deleting external repositories, Specs, or tracker artifacts.
- Canceling existing work as part of Archive or permanent deletion.
- Archiving Paseo workspaces with surviving references or uncertain ownership.

## Further Notes

Home Archive is reversible. Paseo workspace archival can archive agents and terminals and can remove a managed worktree, which is why Home waits for permanent deletion before requesting it.
