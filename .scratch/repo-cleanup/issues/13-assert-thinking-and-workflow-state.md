# 13: Assert Thinking proposal and workflow state

**Status:** needs-triage

`thinking.ts` has 70 survivors and `thinking-store.ts` has 40. `thinkingResult` has 22 (`4272e3d6146c462d`) and `workflow-store.ts` has 45 survivors (`70c33be9f3900b36` is representative).

Through the Thinking API and existing UI tests, verify invalid results are rejected, proposals require explicit acceptance, and the accepted state survives reopen with its original Capture. Verify persistence through the public workflow reads.

- [ ] Add focused assertions at the existing Vitest seams and demonstrate that they fail for representative behavior-changing mutants.
- [ ] Record focused before/after status counts and remaining tested gaps for the selected files. Preserve the existing project-wide mutation scope and both gates.

[Verification findings](08-verify-integrated-cleanup-gates.md)
