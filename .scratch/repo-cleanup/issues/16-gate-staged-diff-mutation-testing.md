# 16: Require 80% confirmed mutation kills on staged diffs

**Status:** ready-for-agent

**Blocked by:** 08 Verify both gates on the integrated revision and commit the completed cleanup.

**What to build:** Add a pre-commit mutation gate alongside the existing staged Fallow audit. Give contributors feedback on the code they are about to commit without requiring a project-wide mutation run.

- [ ] Run the existing staged audit and scope mutation testing to the staged application-code diff, using the existing Vitest runner and mutation configuration. Run the tests against staged content, including partially staged files, using an isolated snapshot if needed.
- [ ] Require at least 80% confirmed kills using `killed / (killed + survived + timeout + flaky + runtime_error)`. Use the report's raw counts because Fallow's built-in score credits timeouts. Show the counts, percentage, and failing outcome in the hook output.
- [ ] Pass diffs that produce no eligible mutants and explain the skip. Fail with an actionable message if eligible mutants exist but none were tested, if the run is incomplete or has pending mutants, or if the baseline or runner fails.
- [ ] Verify passing and failing diffs, docs-only changes, and a partially staged file. Verify that the hook does not modify the index or working tree and that the existing audit still runs.
- [ ] Document setup, how to rerun the gate locally, and how to inspect survivors. Keep project-wide runs separate from the hook.

[Cleanup verification and mutation scoring](08-verify-integrated-cleanup-gates.md)
