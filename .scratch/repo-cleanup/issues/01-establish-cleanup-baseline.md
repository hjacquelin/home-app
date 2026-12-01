# 01: Establish the cleanup baseline

**What to build:** Give maintainers a reproducible starting point for the cleanup that includes the new Paseo SDK adapter tests.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] Run the existing Vitest suite with fresh measured coverage, then run Fallow Health using the coverage output and existing thresholds.
- [ ] Run project-wide mutation testing with the existing Vitest runner and configuration. Keep Fallow’s result cache enabled and record cache hits and elapsed time.
- [ ] Record the revision, tool versions, commands, Health findings, raw mutation status counts, confirmed kill rate defined in the spec, and reported mutant coverage. The complete baseline run has no pending mutants or baseline failures.
- [ ] Use the reported mutant coverage as the acceptance floor and list the highest-priority Health and mutation findings by workflow for tickets 02–07.

[Source spec](../spec.md)
