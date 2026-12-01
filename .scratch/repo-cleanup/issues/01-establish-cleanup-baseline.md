# 01: Establish the cleanup baseline

**What to build:** Give maintainers a reproducible starting point for the cleanup that includes the new Paseo SDK adapter tests.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [x] Run the existing Vitest suite with fresh measured coverage, then run Fallow Health using the coverage output and existing thresholds.
- [ ] Run project-wide mutation testing with the existing Vitest runner and configuration. Keep Fallow’s result cache enabled and record cache hits and elapsed time.
- [ ] Record the revision, tool versions, commands, Health findings, raw mutation status counts, confirmed kill rate defined in the spec, and reported mutant coverage. The complete baseline run has no pending mutants or baseline failures.
- [ ] Use the reported mutant coverage as the acceptance floor and list the highest-priority Health and mutation findings by workflow for tickets 02–07.

[Source spec](../spec.md)

## Comments

### Coverage and Health baseline

Measured revision `1edac7e` in the primary Home checkout, including the Paseo SDK adapter tests. Vitest 5.1.1 passed all 83 tests. The Vitest V8 coverage provider (5.1.1) reported 58.54% statements (1,627/2,779), 51.88% branches (1,263/2,434), 58.17% functions (370/636), and 61.95% lines (1,461/2,358).

```powershell
npm test -- --coverage --coverage.include='src/**/*.{ts,tsx}' --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/cleanup-baseline-coverage
fallow health --coverage .fallow/cleanup-baseline-coverage/coverage-final.json --format json --output-file .fallow/cleanup-baseline-health.json
```

Fallow 3.48.0 Health exited 1 with 58 findings above threshold across 898 analyzed functions (14 critical, 14 high, 30 moderate). The existing thresholds were 20 cyclomatic complexity, 15 cognitive complexity, 30 CRAP, and 60 lines. Fallow matched Istanbul coverage to 635 functions and all 58 files in the coverage input. The coverage and Health JSON paths above are relative to the primary checkout.

### Health priorities by workflow

| Ticket | Start with | Behavior to preserve at existing seams |
| --- | --- | --- |
| 02 | `TopicScreen` and the Thread renderer callback (cyclomatic 55 and 40, both critical), then `LibraryScreen` | Capture persistence, Thread visibility, archive and restore, and eligible permanent deletion through API and browser flows. |
| 03 | `ReportScreen` (critical), `reportResult`, and the ordinary-task branches of `ai-runs.ts` `work` and `handleObservation` | Correlate reports to their run, persist valid completion atomically, and preserve report review state and navigation. |
| 04 | `finalMessages` (critical), SDK `sync` and `subscription`, run `reconcile`, and the cleanup worker in `workspace-cleanup.ts` | Replay across reconnects and verify archival eligibility and retries through the adapter and API. |
| 05 | `InitiativeSpecAction` (critical), `ticketProposal`, the draft launch route, and `publishApprovedDraft` | Verify approved Spec, draft host identity, and publication of the exact approved revision. |
| 06 | The Thinking decision callback and Wayfinder’s `trackerLink` and `WayfinderScreen` (critical), plus server `work` in each workflow | Keep proposal approval explicit and reopen the correct map and tickets from their source Capture. |
| 07 | `UsageReviewScreen`, `UsageReviewResultScreen`, and Web Push `send` (critical), then `ReminderControls` and `reviewResult` | Preserve explicit context sharing and follow-up selection, reminder timing, and deduplication. |
