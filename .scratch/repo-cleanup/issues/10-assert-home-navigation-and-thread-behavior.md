# 10: Assert Home navigation and Thread behavior

**Status:** needs-triage

`client/app.tsx` has 213 survivors, `topic-thread.tsx` has 76, and `topic-edit-form.tsx` has 41. Start with `LinkedScreen` (`53d1f4e742423476`), `LibraryScreen` (`7aa53d62381c1d99`), and `TaskActions` (`550cd550bb263ba2`).

At the existing DOM/Vitest seam, verify linked report navigation, library archive and restore controls, and task and edit outcomes through visible content and actions. Prioritize changed user-visible behavior over markup-only mutants.

- [ ] Add focused assertions at the existing Vitest seams and demonstrate that they fail for representative behavior-changing mutants.
- [ ] Record focused before/after status counts and remaining tested gaps for the selected files. Preserve the existing project-wide mutation scope and both gates.

[Verification findings](08-verify-integrated-cleanup-gates.md)
