# 03: Simplify AI task runs and report review

**What to build:** Keep AI task launch explicit and preserve the way Home saves valid reports and lets the user review them.

**Blocked by:** 01 Establish the cleanup baseline.

**Status:** resolved

- [x] Address Health findings in ordinary AI task launch, report validation and persistence, and report review.
- [x] Use meaningful mutation survivors to strengthen tests for run correlation, atomic completion, and review state and navigation. Verify affected behavior through the existing API and browser tests.
- [x] Record the scoped Health and mutation results. Coordinate edits in shared run code with tickets 04 and 05.

[Source spec](../spec.md)

## Comments

### Verification

Implementation commit `865e404` starts from `c8d7d7b`, the integration tip containing verified ticket 01 and merged ticket 04.

- Ordinary AI tasks still require explicit launch. The existing API tests exercise rejection of user-owned tasks, repeat launch, workspace reuse, and selected Topic context.
- Added API coverage for agent, version, kind, and size checks, fenced reports, and a task write failure after report insertion. A failed write leaves the task open and no saved report, and a later successful turn completes the task and saves its report.
- Added jsdom coverage for report loading, review failures and retries, archived and reviewed states, and navigation to Home or the originating Topic. Tests failed under deliberate removal of the agent check, removal of the completion transaction, and forced navigation to Home.
- Vitest 5.1.1 passed all 177 tests across 20 files. V8 measured 77.43% statements, 73.53% branches, 75.82% functions, and 81.45% lines. The build and all 25 Playwright tests passed on `a695a1f`, which also strengthened the sidecar tests to exercise validation within a completed turn.
- Fallow Health 3.48.0 measured zero ticket 03 findings. `reportResult`, `ReportScreen`, and the shared `handleObservation` finding present after ticket 04 cleared. The whole-project gate still exited 1 with 17 findings, compared with 30 after 02/07 and 20 after 04. The two remaining findings in `ai-runs.ts` are ticket 05's draft launch and publication handlers. Health thresholds were unchanged.

Reports are in this worktree under `.fallow/`. The Health report is `cleanup-03-final-health.json` and uses `cleanup-03-final-coverage/coverage-final.json`.

```powershell
npm test -- --coverage --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/cleanup-03-final-coverage
fallow health --coverage .fallow/cleanup-03-final-coverage/coverage-final.json --format json --output-file .fallow/cleanup-03-final-health.json
$env:HOME_TEST_CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
npm run test:e2e
npm run build
playwright test e2e/ai-reports.spec.ts
```

### Targeted mutation

Fallow 3.48.0 completed all 35 mutants at six selected lines covering report envelope validation, agent correlation, task completion, and review availability and navigation. The report recorded 34 killed, 1 survived, 100% mutant coverage, and zero pending, timeouts, flaky results, runtime errors, or baseline failures. The confirmed kill rate was 97.14%.

The invalid envelope cases cover version and kind checks that survived in ticket 01. The corrected recovery fixture killed `deb73196c0d0487f`, which permits a file report without an agent ID. The remaining survivor, `14cc1811710b2972`, returns `undefined` instead of `null` for an invalid envelope. The exercised report API treats both as absence.

```powershell
fallow mutation --diff-file .fallow/cleanup-03-targets.diff --config .fallow-mutation.json --allow-dirty --concurrency 4 --format json --output-file .fallow/mutation/cleanup-03-verified.json
```
