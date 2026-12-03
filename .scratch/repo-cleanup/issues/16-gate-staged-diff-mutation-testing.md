# 16: Require 80% confirmed mutation kills on staged diffs

**Status:** resolved

**Blocked by:** 08 Verify both gates on the integrated revision and commit the completed cleanup.

**What to build:** Add a pre-commit mutation gate alongside the existing staged Fallow audit. Give contributors feedback on the code they are about to commit without requiring a project-wide mutation run.

- [x] Run the existing staged audit and scope mutation testing to the staged application-code diff, using the existing Vitest runner and mutation configuration. Run the tests against staged content, including partially staged files, using an isolated snapshot if needed.
- [x] Require at least 80% confirmed kills using `killed / (killed + survived + timeout + flaky + runtime_error)`. Use the report's raw counts because Fallow's built-in score credits timeouts. Show the counts, percentage, and failing outcome in the hook output.
- [x] Pass diffs that produce no eligible mutants and explain the skip. Fail with an actionable message if eligible mutants exist but none were tested, if the run is incomplete or has pending mutants, or if the baseline or runner fails.
- [x] Verify passing and failing diffs, docs-only changes, and a partially staged file. Verify that the hook does not modify the index or working tree and that the existing audit still runs.
- [x] Document setup, how to rerun the gate locally, and how to inspect survivors. Keep project-wide runs separate from the hook.

[Cleanup verification and mutation scoring](08-verify-integrated-cleanup-gates.md)

## Comments

The Windows Git fixture used the installed Fallow and Vitest runners. The passing case killed one mutant while unstaged source and test edits and a new untracked test would have failed on load. The gate rejected one survivor, a broken baseline, and an eligible mutant with no coverage. It explicitly skipped docs-only and comment-only changes. The fixture compared the working tree diffs, staged diffs, and raw index bytes before and after each check. A real Git commit invoked the staged audit and mutation gate. A separate disposable copy of Home passed a one-mutant recheck using the repository's existing Vitest configuration.
