# 14: Assert Paseo recovery and report results

**Status:** needs-triage

`paseo-sdk.ts` has 57 survivors, `paseo-transcript.ts` has 41, and `paseo-result-file.ts` has 34. Start with `subscription` (`78b9b6db72d78a5f`), `finalMessages` (`a08d94f4d71982f6`), and `readResult` (`d39ea593a3340b59`).

Use the real adapter with the fake SDK client and existing API fixtures to assert reconnect replay, correlated result selection, and terminal report state for valid, stale, and malformed results. Use the existing archival API cases for eligible-workspace retry behavior.

- [ ] Add focused assertions at the existing Vitest seams and demonstrate that they fail for representative behavior-changing mutants.
- [ ] Record focused before/after status counts and remaining tested gaps for the selected files. Preserve the existing project-wide mutation scope and both gates.

[Verification findings](08-verify-integrated-cleanup-gates.md)
