# 15: Assert Usage Review and reminder outcomes

**Status:** needs-triage

`usage-review.ts` has 47 survivors and 7 timeouts. `reminders.ts` has 12 survivors and 5 timeouts. Start with follow-up task creation (`9876f376abfabd83`) and inspect reminder timeouts such as `f2bf88ea36bf6cb9`.

Through existing Usage Review API and reminder tests, assert that only accepted follow-ups become tasks, shared context follows the user selection, and due reminders respect timing and deduplication. Use controlled time at the reminder seam.

- [ ] Add focused assertions at the existing Vitest seams and demonstrate that they fail for representative behavior-changing mutants.
- [ ] Record focused before/after status counts and remaining tested gaps for the selected files. Preserve the existing project-wide mutation scope and both gates.

[Verification findings](08-verify-integrated-cleanup-gates.md)
