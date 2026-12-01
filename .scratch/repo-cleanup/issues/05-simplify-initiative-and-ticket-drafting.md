# 05: Simplify Initiative and ticket drafting

**What to build:** Keep the path from an Initiative’s approved Spec to published tickets reliable and preserve the user’s approval of the exact draft revision in Paseo.

**Blocked by:** 01 Establish the cleanup baseline.

**Status:** resolved

- [x] Address Health findings in Initiative and drafting flows while preserving Spec approval, verified draft-host isolation, and exact-revision publication.
- [x] Strengthen tests for meaningful survivors where invalid or stale approval, or an unexpected host, could allow a draft or publication to proceed incorrectly.
- [x] Verify the affected flows at the existing API, adapter, and browser seams and record scoped Health and targeted mutation results.

[Source spec](../spec.md)

## Comments

### Behavior and verification

- Home checks for an approved Spec before contacting Paseo. An unavailable or same-host configuration fails closed, and a proposal exceeding the existing message limit cannot be published.
- The API tests exercise stale approval, replay of the exact approved revision after restart, and publication when the tracker becomes available again. The restart tests wait for the fake adapter to finish replaying instead of polling for approval.
- The project-map parser preserves the existing JSON errors, checkout path rules and optional project IDs. Startup still resolves local project keys at the point where it builds the adapter configuration.
- Temporarily bypassing the preflight Spec guard and the proposal message limit each failed both end-to-end drafting API cases. Both guards passed after restoration.

Node v24.22.3, Vitest and V8 coverage 5.1.1, and Fallow 3.48.0. On implementation revision `42ca946`, which includes integration tip `c8d7d7b`, the focused Initiative, drafting, SDK adapter, project map and UI tests passed (52 tests across five files). The full Vitest coverage run passed 187 tests across 21 files. The build and the focused Initiative Playwright scenario passed with Chrome.

```powershell
npm test -- src/server/draft-projects.test.ts src/server/ticket-drafting.test.ts src/server/initiative.test.ts src/server/paseo-sdk.test.ts src/client/initiative-controls.test.ts
npm test -- --coverage --coverage.include='src/**/*.{ts,tsx}' --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/cleanup-05-merged-coverage
fallow health --coverage .fallow/cleanup-05-merged-coverage/coverage-final.json --format json --output-file .fallow/cleanup-05-merged-health.json
$env:HOME_TEST_CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
npm run build
npx playwright test e2e/initiative.spec.ts --workers=1
```

Measured Fallow Health reported **zero ticket 05 findings**, clearing all seven matching baseline findings. These were the draft launch and publication handlers, proposal validator, three Initiative UI findings, and the draft-host project-map check. The project gate exited 1 with 13 findings. The remaining shared `ai-runs.ts` finding is `handleObservation`. V8 measured 75.92% statements, 71.79% branches, 75.42% functions, and 79.68% lines. Fallow matched the coverage input for all 59 files.

### Targeted mutation

The line-targeted Fallow run selected draft-host identity, exact approval, Spec eligibility, the proposal message limit, and draft project path and ID checks. The final pass reused 23 cached results. It ran for 230.8 seconds and hit its four-minute budget with 11 of 42 mutants pending.

| Run | Killed | Survived | Pending | No coverage | Confirmed kill rate among completed mutants |
| --- | ---: | ---: | ---: | ---: | ---: |
| 150-second guard pass | 23 | 1 | 18 | 0 | 95.83% |
| Four-minute guard pass | 29 | 2 | 11 | 0 | 93.55% |

The final pass reported 100% scoped mutant coverage and zero timeouts, flaky results, runtime errors, and baseline failures. It killed replacements of the exact approval comparison and invalid draft-project checks. The two survivors alter the missing-message check and change its return from null to undefined. The proposal caller treats either return as no proposal. The missing-message mutant is the current counterpart of baseline survivor `f56cac7bc1cbd669`. The oversized-message test independently catches removal of the length check. The Spec preflight bypass, the counterpart of `9b9fff8e9f5da867`, remained pending in Fallow and failed both drafting cases in a separate manual mutation check.

```powershell
fallow mutation --diff-file .fallow/cleanup-05-guards.diff --config .fallow-mutation.json --concurrency 4 --time-budget 150s --format json --output-file .fallow/mutation/cleanup-05-guards.json
fallow mutation --diff-file .fallow/cleanup-05-guards.diff --config .fallow-mutation.json --concurrency 4 --time-budget 4m --format json --output-file .fallow/mutation/cleanup-05-guards-final.json
```

The selection marks `ai-runs.ts` lines 35, 115 and 276, `ticket-drafting.ts` line 57, and `draft-projects.ts` lines 16–17 on the measured revision. The earlier broad exploratory run in `.fallow/mutation/cleanup-05.json` recorded one survivor and 333 pending before the time budget and mutant cap, and detected a commit during the run. The guard results report a clean worktree throughout.
