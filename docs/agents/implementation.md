# Implementation in Home

## Set up a worktree

Run `./scripts/setup-worktree.ps1` from PowerShell in a fresh worktree. Run the tests in the same shell so they inherit Node and Chrome settings. For mutation runner timeouts, see the pre-commit instructions in the [README](../../README.md#pre-commit-checks).

## Hand off a ticket

Include the ticket and spec links, the user-approved test entry points, and the behavior and checks that must pass before the ticket is complete. Treat an approval already recorded in the spec or conversation as confirmation for the same test approach. Ask again when the approach needs a material change.

## Check pre-upgrade claims before publishing a spec

When a requirement makes a claim about historical records, inspect the pre-upgrade schema first and demonstrate the claim on a representative old record before the spec is published. When an old record is not available, settle the fallback behavior in the spec instead of leaving the claim assumed.

## Plan and review an ownership change

Add applicable acceptance criteria to the ticket before implementation:

- Start with records from before the upgrade and reopen them through the new owner.
- Exercise the retired entry point directly and verify it rejects new work while existing records remain accessible.
- Repeat the launch or callback and verify the uniqueness rules for the new owner. Include migrated records when they can collide with new ones.

Use the existing browser workflow for reopening and navigation. Use focused server or store tests for migration, direct launch rejection, and retries. During spec review, trace both existing and new records through the diff and check that the tests cover each applicable case.
