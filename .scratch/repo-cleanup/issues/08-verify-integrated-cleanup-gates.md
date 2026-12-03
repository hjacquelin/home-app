# 08: Verify both gates on the integrated revision

**What to build:** Give maintainers end-to-end evidence that the integrated cleanup meets the spec without weakening coverage or changing Home’s behavior.

**Blocked by:** 02 Simplify Capture and Topic workflows, 03 Simplify AI task runs and report review, 04 Strengthen Paseo recovery and workspace cleanup, 05 Simplify Initiative and ticket drafting, 06 Simplify Thinking and Wayfinder workflows, and 07 Simplify usage review and reminders.

**Status:** resolved

- [x] Run the build and existing Vitest and Playwright suites. Generate fresh Vitest coverage and verify that Fallow Health exits with code 0 under the existing thresholds and analysis scope.
- [x] Run complete project-wide mutation testing with the existing Vitest scope, exclusions, and result cache enabled. Record cache hits, elapsed time, and raw status counts. Verify that no mutants are pending and there are no baseline failures.
- [x] Verify a confirmed kill rate of at least 80% using the formula in the spec and mutant coverage at or above ticket 01’s recorded floor.
- [x] If either gate fails, record the remaining findings and define focused follow-up tickets. Keep this verification ticket open until both gates pass.

[Source spec](../spec.md)

## Verification worksheet

Tickets 01–07 are resolved in candidate `85de476`. The parent owns execution in the primary checkout, where the mutation result cache is available. Record the final revision, tool versions, exact commands, exit codes, and report paths. If review changes the candidate, tie acceptance evidence to the revised integration and record which runs were repeated.

| Check | Evidence to record |
| --- | --- |
| Build and existing suites | Successful `npm run build` and `npm run test:e2e` (which also runs the build), plus the existing Vitest pass and counts from the fresh coverage run. |
| Health | Vitest coverage command and JSON path, reported coverage, Health command and JSON path, exit code 0, and findings under the existing thresholds and analysis scope. |
| Full mutation run | Exact `npm run test:mutation` command and JSON path. Confirm project-wide `scope.kind = all`, `runner.name = vitest`, unchanged configuration including the `e2e/**` exclusion, enabled result cache, `completion.status = complete`, zero pending, zero sampled out, and no baseline failures. Record errors if present, cache hits and stores, and elapsed time. |
| Confirmed kills and mutant coverage | Record every raw `summary.counts` status and the built-in score for reference. Divide `killed` by `killed + survived + timeout + flaky + runtime_error` and require at least 80%. Compare `summary.coverage` to the ticket 01 floor of `0.5953738910012675` (59.5374%). Use the unrounded values to decide both comparisons. |

Read the final mutation JSON with `Get-Content -Raw` and `ConvertFrom-Json`. Check `completion`, `scope`, `runner`, `cache`, `elapsed_ms`, `baseline_failures`, and `errors`. Reconcile `summary.counts` with `mutants` grouped by `status` before calculating. For a fixed tested denominator, the kill shortfall is `max(0, ceiling(0.8 × denominator) − killed)`. Recalculate both gates after follow-up work because exercising previously uncovered mutants can increase the tested denominator.

If either threshold misses, keep this ticket open. Group surviving, timed-out, flaky, runtime-error, and uncovered entries by status, file, and function. Use representative mutant IDs, locations, and covering tests from the report to propose focused follow-ups for parent coordination. Describe the observable behavior each proposed test would cover at an existing Vitest seam and the findings that motivate it.

## Evidence for `fbb867a`

The parent ran verification in the primary checkout. All paths below are relative to that checkout.

- Fresh Vitest coverage passed all 198 tests and reported 83.48% lines and 76.13% branches. Coverage JSON is at `.fallow/cleanup-final-coverage/coverage-final.json`.
- Fallow Health exited 0. The `.fallow/cleanup-final-health.json` report confirms Fallow 3.48.0, zero findings across 1,157 functions, and Istanbul coverage matched to 719 functions and all 59 input files. Thresholds were 20 cyclomatic complexity, 15 cognitive complexity, 30 CRAP, and 60 lines.
- `npm run test:e2e -- --workers=4` passed the build and all 27 Chromium scenarios via installed Chrome.
- The parent completed `npm run test:mutation -- --format json --output-file .fallow/mutation/cleanup-final.json` using the existing project-wide Vitest scope and `e2e/**` exclusion. The report shows Fallow 3.48.0, Vitest 5.1.1, Node v24.22.3, `scope.kind = all`, and `completion.status = complete`. With the result cache enabled, the run recorded 0 hits and 4,996 stores. Elapsed time was 5,468,387 ms (1 h 31 min 8 s). Baseline failures, errors, and sampled-out mutants were all zero.

| Report status | Count |
| --- | ---: |
| Total | 6,685 |
| Killed | 3,457 |
| Survived | 1,539 |
| Timeout | 67 |
| Flaky | 108 |
| Runtime error | 0 |
| No coverage | 1,102 |
| Pruned | 412 |
| Pending | 0 |
| Equivalent | 0 |
| Compile error | 0 |
| Not killed by target | 0 |

The 6,685 mutant rows reconcile with the summary. Confirmed kills were **66.8536%** (`3457 / (3457 + 1539 + 67 + 108 + 0)`), below the **80%** gate. Fallow's built-in score was 69.6030%. Mutant coverage was **82.4326%** (reported fraction `0.8243264785589033`), above the **59.5374%** floor. At the current tested denominator of 5,171, reaching 80% requires 4,137 kills, or 680 additional confirmed kills. Even converting all 175 timeouts and flaky results to confirmed kills would leave 505 additional kills needed at that denominator. Ticket 08 remains open.

## Follow-up and recheck sequence

- [09 Make AI run and API mutation outcomes repeatable](09-stabilize-mutation-test-outcomes.md)
- [10 Assert Home navigation and Thread behavior](10-assert-home-navigation-and-thread-behavior.md)
- [11 Assert Initiative draft validation and publication](11-assert-draft-validation-and-publication.md)
- [12 Assert Wayfinder tracker and relink behavior](12-assert-wayfinder-tracker-and-relink-behavior.md)
- [13 Assert Thinking proposal and workflow state](13-assert-thinking-and-workflow-state.md)
- [14 Assert Paseo recovery and report results](14-assert-paseo-recovery-and-report-results.md)
- [15 Assert Usage Review and reminder outcomes](15-assert-usage-review-and-reminder-outcomes.md)

Start with 09 on the shared AI/API fixtures while the independent UI and Wayfinder slices assess their largest survivor groups. Land fixture changes before evaluating AI run, draft, or recovery results that rely on them. Prioritize survivors that change observable outcomes, then work outward from the largest remaining tested groups. Counts identify where to look and do not predict how many kills a ticket will add.

For each slice, run its existing Vitest tests with the new assertions, then run mutation checks scoped to the affected source files with the existing runner config and cache. Use comparable focused runs before and after the slice, recording exact commands, revision, selected files, per-status counts and representative IDs. Repeat targeted checks for unstable outcomes. Track confirmed kills and the tested denominator separately as results land. If the combined evidence falls short, pick additional tested survivors before spending another full run. Keep coverage under observation when tests reach previously uncovered mutants.

On the next integrated candidate, regenerate Vitest coverage, check Health with the existing thresholds, and rerun the build and browser suite. Have the parent run one complete cached mutation check from the primary checkout with the unchanged project-wide scope and a fresh report path. Use that report to recalculate both acceptance thresholds before resolving 08.

## Follow-up verification for `4e4e6a2`

Tickets 09–15 are resolved. Their merged changes add or strengthen tests and leave production code unchanged.

- Fresh V8 coverage passed all 234 Vitest tests and measured 84.57% lines and 78.47% branches. The report is `.fallow/cleanup-followup-coverage/coverage-final.json`.
- Fallow Health exited 0 with zero findings across 1,195 functions under the existing thresholds. The report is `.fallow/cleanup-followup-health.json`.
- The build and all 27 Playwright scenarios passed with installed Chrome.
- The project-wide Vitest mutation run completed with zero pending, sampled-out, baseline-failure, or runtime-error results. Fallow reused 326 results and stored 4,752. The run took 3 h 33 min 56 s.

```powershell
npm test -- --maxWorkers=4 --coverage '--coverage.include=src/**/*.{ts,tsx}' --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/cleanup-followup-coverage
fallow health --coverage .fallow/cleanup-followup-coverage/coverage-final.json --format json --output-file .fallow/cleanup-followup-health.json
npm run test:e2e -- --workers=4
npm run test:mutation -- --format json --output-file .fallow/mutation/cleanup-followup.json
```

| Report status | Count |
| --- | ---: |
| Total | 6,685 |
| Killed | 3,710 |
| Survived | 1,368 |
| Timeout | 196 |
| Flaky | 24 |
| No coverage | 975 |
| Pruned | 412 |

Confirmed kills rose from **66.8536% to 70.0264%** (`3710 / 5298`). Fallow's built-in score was 74.0614%. Mutant coverage rose to **84.4572%**, above the **59.5374%** floor. The full reports contain the same 6,685 mutant IDs. Of the prior survivors, 187 became confirmed kills. Another 77 previously uncovered mutants became kills, while 19 former kills timed out.

The confirmed kill gate still needs **529 additional kills** at the current tested count. The largest survivor groups are Home navigation (206), Wayfinder server flows (117), AI Runs (106), and draft validation (80). The Fastify API and AI Runs account for 84 of the 196 timeouts. Ticket 08 remains open.

### Scoped Home navigation follow-up

Added DOM tests for both Home URLs, the current-page link state, the New Capture link, and malformed report, Wayfinder, and Usage Review routes. The complete line-scoped run reported 24 kills and 10 survivors across 34 mutants. Comparing the same IDs with the project-wide report, 20 former survivors were killed and all four previous kills stayed killed. There were no timeouts, flaky results, or pending mutants in this selection. The local report is `.fallow/mutation/cleanup-navigation-recheck.json`. These results cover the selected navigation lines. The project-wide gate remains open.

### Home and Thread follow-up

The Home and Thread DOM tests cover report polling, route and action behavior, editing and retrying saves, and task callbacks. Across the four completed scoped reports, the latest measured outcome per mutant ID shows 102 former survivors and 18 previously uncovered mutants killed. Three uncovered mutants became survivors. All 366 prior kills in the comparison stayed killed. The 120 additional kills and 21 additional tested mutants close 103.2 of the 528.4 gap before rounding.

The reports are `cleanup-home-depth.json`, `cleanup-home-depth-polling.json`, `cleanup-topic-editor-depth.json`, and `cleanup-thread-depth.json` in `.fallow/mutation/`. This comparison includes the earlier 20 navigation kills. All 260 Vitest tests passed with two workers, measured Health exited 0, and the build passed. A prior four-worker run hit the five-second timeout in a ticket-drafting test.

The Thinking form and results tests cover failed context loading, duplicate submit protection, pending session links, and explicit proposal approval. `.fallow/mutation/cleanup-thinking-ui-depth.json` records 23 former survivors and five previously uncovered mutants killed. One previously uncovered mutant survived, and 85 prior kills stayed killed. Fallow marked the report partial because this ticket was edited during the run. Pending a clean recheck, the affected outcomes are outside the strict scoped comparison below.

### Integrated scoped evidence at `e124874`

The Wayfinder, Drafting, and AI Recovery test branches were merged into the integration branch. Measured verification passed all 358 Vitest tests with 87.33% line coverage and 83.18% branch coverage. Fallow Health reported zero findings, and the build passed. Local reports are in `.fallow/cleanup-depth-integrated-coverage/` and `.fallow/cleanup-depth-integrated-health.json`.

The matched-ID comparison in `.fallow/cleanup-depth-evidence/integrated-scoped-comparison.json` combines the client and agent reports against `cleanup-followup.json`. It records 338 former survivors, 138 previously uncovered mutants, and four former timeouts now killed. Another 22 uncovered mutants received tested outcomes. The 480 additional kills and 160 additional tested mutants close 352 of the 528.4 gap before rounding. All 614 explicitly rerun prior kills in the comparison stayed killed. The remaining gap estimate is 176.4. The complete project-wide run will establish the actual rate.

The next client slice covers report links, Markdown rendering, and review queue retries. The complete scoped run at `.fallow/mutation/cleanup-ai-report-ui-depth.json` adds 19 confirmed kills and six tested mutants, closing another 14.2 of the gap.

### Second scoped follow-up

The report parser and result-file tests cover fenced envelopes, request correlation, exact sizes, UTF-8, and publication windows. The complete report at `.fallow/mutation/cleanup-report-result-depth.json` records 28 additional kills across matching IDs and five more tested mutants. The test snapshot `f86394f` passed 383 Vitest tests with 87.41% line coverage and 83.39% branch coverage. Measured Health exited 0, and the build passed. All 27 Chromium scenarios passed in this verification cycle.

The integration at `90fbc7e` adds Usage Review and workflow persistence tests, a second Wayfinder pass, Fastify API tests, and Capture and reminder interaction tests. Native rechecks confirmed 16 Usage Review and workflow kills and 41 Wayfinder kills. The strict comparison in `.fallow/cleanup-depth-evidence/latest-scoped-comparison.json` measured 556 additional kills across matched IDs and 183 additional tested mutants. That closes 409.6 of the initial gap before rounding. Pending scoped confirmations and the complete project-wide run will determine the final rate.

### Project-wide verification candidate

The test snapshot `d2a9ac3` includes the clean Thinking and AI store slices. All 456 Vitest tests passed with 89.69% line coverage and 86.64% branch coverage. Measured Fallow Health exited 0 with zero findings, and the build passed. Evidence is in `.fallow/cleanup-final-integrated-coverage/` and `.fallow/cleanup-final-integrated-health.json`.

The complete scoped reports record 732 additional kills and 271 more tested mutants. Those close 515.2 of the initial gap after allowing for the larger tested denominator. In a separate controlled API replay, 53 other exact baseline IDs failed their tests on the mutant and the original source passed. The baseline outcomes for those 53 were already tested. Counting both types of evidence closes 568.2 of the initial gap. The raw comparison and replay are in `.fallow/cleanup-depth-evidence/latest-scoped-comparison.json` and `.fallow/cleanup-depth-evidence/api-depth/api-depth-exact.json`. This is the evidence for starting the full run. Ticket 08 remains open until the complete project-wide JSON verifies both thresholds.

### Final verification for `adf23fd`

The build, all 456 Vitest tests, and all 27 Chromium scenarios passed. Fresh Vitest coverage was 89.69% lines and 86.64% branches. Fallow Health exited 0 with zero findings under the existing thresholds (20 cyclomatic complexity, 15 cognitive complexity, 30 CRAP, and 60 lines).

```powershell
npm test -- --maxWorkers=2 --coverage '--coverage.include=src/**/*.{ts,tsx}' --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/cleanup-final-integrated-coverage
fallow health --coverage .fallow/cleanup-final-integrated-coverage/coverage-final.json --format json --output-file .fallow/cleanup-final-integrated-health.json
npm run build
npm run test:e2e -- --workers=2
npm run test:mutation -- --concurrency 4 --format json --output-file .fallow/mutation/cleanup-verification-adf23fd.json
```

The project-wide run exited 0 in 2 h 6 min 14 s. It used Fallow 3.48.0, Vitest 5.1.1, and Node 24.22.3 with the existing selection and exclusions. Fallow recorded 831 cache hits and 4,752 stored results. The report is complete with zero baseline failures, runner errors, sampled-out entries, or worktree changes. The counts below match all 6,685 unique mutant rows in the JSON.

| Report status | Count |
| --- | ---: |
| Total | 6,685 |
| Killed | 4,645 |
| Survived | 938 |
| Timeout | 75 |
| Flaky | 5 |
| No coverage | 610 |
| Pruned | 412 |
| Pending, runtime error, compile error, equivalent, not killed by target | 0 each |

Confirmed kills reached **82.0237%** (`4645 / 5663`), 114 kills above the minimum at this tested denominator. Mutant coverage reached **90.2758%**, above the **59.5374%** floor. Fallow's built-in score was 83.4217%. The matched full reports show 939 new kills and four previous kills that timed out, for a net gain of 935. The largest remaining survivor groups are Home (`app.tsx`, 144), AI Runs (124), Wayfinder (70), and Thinking (53).

Both acceptance gates passed. The staged-diff hook is tracked in [ticket 16](16-gate-staged-diff-mutation-testing.md).
