# 01: Establish the cleanup baseline

**What to build:** Give maintainers a reproducible starting point for the cleanup that includes the new Paseo SDK adapter tests.

**Blocked by:** None (can start immediately).

**Status:** resolved

- [x] Run the existing Vitest suite with fresh measured coverage, then run Fallow Health using the coverage output and existing thresholds.
- [x] Run project-wide mutation testing with the existing Vitest runner and configuration. Keep Fallow’s result cache enabled and record cache hits and elapsed time.
- [x] Record the revision, tool versions, commands, Health findings, raw mutation status counts, confirmed kill rate defined in the spec, and reported mutant coverage. The complete baseline run has no pending mutants or baseline failures.
- [x] Use the reported mutant coverage as the acceptance floor and list the highest-priority Health and mutation findings by workflow for tickets 02–07.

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

### Project-wide mutation baseline

```powershell
npm run test:mutation -- --format json --output-file .fallow/mutation/cleanup-baseline.json
```

The report for `1edac7e` confirms complete `all` scope with Fallow 3.48.0, Vitest 5.1.1, and Node v24.22.3. The existing runner configuration and `e2e/**` exclusion were used. With the result cache enabled, Fallow reported 3,315 hits and 195 stored results. Elapsed time was 7,344,204 ms (2 h 2 min 24 s). The JSON report path is relative to the primary checkout.

| Report status | Count |
| --- | ---: |
| Total | 6,726 |
| Killed | 2,330 |
| Survived | 1,180 |
| Timeout | 232 |
| Flaky | 16 |
| Runtime error | 0 |
| No coverage | 2,554 |
| Pruned | 414 |
| Pending | 0 |
| Equivalent | 0 |
| Compile error | 0 |
| Not killed by target | 0 |

The report lists zero baseline failures, zero errors, and zero sampled-out mutants. The confirmed kill rate was **62.0011%** (`2330 / (2330 + 1180 + 232 + 16 + 0)`). Fallow's built-in score was 68.4661%. Ticket 08's mutant coverage floor is **59.5374%** (reported fraction `0.5953738910012675`).

### Mutation priorities by workflow

| Ticket | Findings from the fresh report |
| --- | --- |
| 02 | Start with Capture persistence and note validation in `src/server/app.ts` (30 survivors, including `a6c421b372d1e752` and `31bba646ab900eb2`). The Thread UI has 264 no-coverage mutants. Exercise Thread visibility and Topic archival, restoration, and deletion through existing browser and API scenarios. |
| 03 | Start with report validation and the ordinary-task observation path. `src/domain/report.ts` has 36 survivors, including `872d12a61774cc52` at the report input guard. `handleObservation` has survivors such as `a5d02b7093d808e9` at run correlation. Exercise report review navigation in the browser (`ai-reports.tsx` has 102 no-coverage mutants). |
| 04 | Prioritize SDK timeline reconciliation (69 survivors and 122 with no coverage in `paseo-sdk.ts`, including `0d1c38c5b12e31e2` in `sync`), transcript replay (50 survivors), and durable archival and retry (14 survivors in `workspace-cleanup.ts`, including `d98c4940c44cd00b`). |
| 05 | Prioritize draft launch eligibility and proposal validation. The draft launch route has conditional survivor `9b9fff8e9f5da867`, and `ticket-drafting.ts` has 115 survivors, including proposal guard `f56cac7bc1cbd669`. Use the publication flow to verify that stale approvals and an unverified draft host cannot lead to publication. |
| 06 | Prioritize proposal state and validation (75 survivors in server Thinking, 41 in its store, and `4a8a513ba34492ba` in domain validation), plus Wayfinder launch and tracker parsing (142 and 62 survivors respectively, including `964e7015074c1fd7` and `c995d6255cb379f2`). Check the reopened map and ticket links against the source Capture. |
| 07 | Prioritize usage review context selection and accepted follow-ups (91 survivors in the usage review server and 36 in its domain validator). Exercise the reminder eligibility and timing branches in `check` (28 survivors in `reminders.ts`, including `901dbee9eddefec0` and `250f446b18d32a32`). |
