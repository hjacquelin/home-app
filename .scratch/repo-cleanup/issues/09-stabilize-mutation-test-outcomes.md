# 09: Make AI run and API mutation outcomes repeatable

**Status:** needs-triage

`ai-runs.ts` has 44 flaky and 7 timed-out mutants. `app.ts` has 22 flaky and 21 timed-out mutants. Start with `reconcile` (`516a1c23417fb14e`) and the request hook (`8fffb1db25c09faa`).

Use existing Fastify integration fixtures to assert terminal run state across reconnect and request outcomes. Control fixture clocks or completion signals and clean up workers between tests. Repeat focused mutation runs to distinguish a reproducible test failure from a timeout or inconsistent result. Preserve production timeouts and runner configuration.

- [ ] Add focused assertions at the existing Vitest seams and demonstrate that they fail for representative behavior-changing mutants.
- [ ] Record focused before/after status counts and remaining tested gaps for the selected files. Preserve the existing project-wide mutation scope and both gates.

[Verification findings](08-verify-integrated-cleanup-gates.md)
