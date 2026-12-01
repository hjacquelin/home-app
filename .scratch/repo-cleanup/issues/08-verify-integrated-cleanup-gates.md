# 08: Verify both gates on the integrated revision

**What to build:** Give maintainers end-to-end evidence that the integrated cleanup meets the spec without weakening coverage or changing Home’s behavior.

**Blocked by:** 02 Simplify Capture and Topic workflows, 03 Simplify AI task runs and report review, 04 Strengthen Paseo recovery and workspace cleanup, 05 Simplify Initiative and ticket drafting, 06 Simplify Thinking and Wayfinder workflows, and 07 Simplify usage review and reminders.

**Status:** ready-for-agent

- [ ] Run the build and existing Vitest and Playwright suites. Generate fresh Vitest coverage and verify that Fallow Health exits with code 0 under the existing thresholds and analysis scope.
- [ ] Run complete project-wide mutation testing with the existing Vitest scope, exclusions, and result cache enabled. Record cache hits, elapsed time, and raw status counts. Verify that no mutants are pending and there are no baseline failures.
- [ ] Verify a confirmed kill rate of at least 80% using the formula in the spec and mutant coverage at or above ticket 01’s recorded floor.
- [ ] If either gate fails, record the remaining findings and define focused follow-up tickets. Keep this verification ticket open until both gates pass.

[Source spec](../spec.md)
