# 12: Assert Wayfinder tracker and relink behavior

**Status:** needs-triage

`wayfinder.ts` has 119 survivors and `wayfinder-tracker.ts` has 59. Start with `trackerMarkdown` (`dcbbe00b0f5fa5d8`), `trackerMap` (`830817be2fb1837b`), and relink (`a27b9b4ef00ad72e`).

Use the existing Wayfinder API scenarios to exercise valid and malformed tracker documents, verify relink preserves the source Capture association, and check reopened map and ticket links.

- [ ] Add focused assertions at the existing Vitest seams and demonstrate that they fail for representative behavior-changing mutants.
- [ ] Record focused before/after status counts and remaining tested gaps for the selected files. Preserve the existing project-wide mutation scope and both gates.

[Verification findings](08-verify-integrated-cleanup-gates.md)
