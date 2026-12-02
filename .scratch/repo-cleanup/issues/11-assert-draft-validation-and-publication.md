# 11: Assert Initiative draft validation and publication

**Status:** needs-triage

`ticket-drafting.ts` has 113 survivors. Start with `proposalPayload` (`e06e41139072df56`), `validTicketMarkdown` (`60f20f63fb281c4f`), and `publishApprovedDraft` in `ai-runs.ts` (`5a49397b2356010b`, 21 unresolved tested outcomes in the function).

Through the Initiative draft API and fake Paseo adapter, verify malformed proposals cannot publish, stale approvals cannot publish a different revision, and publication requires verified draft-host identity. Assert the resulting tracker writes and API state.

- [ ] Add focused assertions at the existing Vitest seams and demonstrate that they fail for representative behavior-changing mutants.
- [ ] Record focused before/after status counts and remaining tested gaps for the selected files. Preserve the existing project-wide mutation scope and both gates.

[Verification findings](08-verify-integrated-cleanup-gates.md)
