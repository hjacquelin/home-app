# 13: Assert Thinking proposal and workflow state

**Status:** resolved

`thinking.ts` has 70 survivors and `thinking-store.ts` has 40. `thinkingResult` has 22 (`4272e3d6146c462d`) and `workflow-store.ts` has 45 survivors (`70c33be9f3900b36` is representative).

Through the Thinking API and existing UI tests, verify invalid results are rejected, proposals require explicit acceptance, and the accepted state survives reopen with its original Capture. Verify persistence through the public workflow reads.

- [x] Add focused assertions at the existing Vitest seams and demonstrate that they fail for representative behavior-changing mutants.
- [x] Record focused before/after status counts and remaining tested gaps for the selected files. Preserve the existing project-wide mutation scope and both gates.

[Verification findings](08-verify-integrated-cleanup-gates.md)

## Evidence

The Thinking API tests use Fastify, SQLite, and the existing fake Paseo adapter. They exercise invalid result envelopes, the 24,000-character result boundary, and attempts to accept without a proposal. A restart scenario verifies that a pending plan leaves the Thread untouched, acceptance saves the plan with its original Capture even when another Capture exists, and repeated acceptance does not duplicate it. The public Topic read also keeps the Reflection in the Thread and out of the Capture list. The existing DOM test checks that a completion proposal links to the correct task and still requires a decision.

### Mutation checks

The reference is ticket 08's complete report for `fbb867a` in the original checkout. Its file slices were:

| File | Killed | Survived | Timeout | Flaky | No coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| `src/client/thinking-controls.tsx` | 65 | 54 | 0 | 0 | 20 |
| `src/domain/thinking.ts` | 51 | 22 | 0 | 0 | 8 |
| `src/server/thinking-store.ts` | 117 | 40 | 0 | 0 | 6 |
| `src/server/thinking.ts` | 99 | 70 | 3 | 3 | 33 |
| `src/server/workflow-store.ts` | 224 | 45 | 2 | 9 | 24 |

The paired checks explicitly selected the same 29 previously surviving IDs. Counts come from `recheck.mutants`. Fallow carries over earlier outcomes for mutants outside the recheck. The commands used Fallow 3.48.0, Vitest 5.1.1, and Node 24.22.3.

```powershell
$ids = @(
  '4272e3d6146c462d', '5b71e15569912d73', 'e3f73c1592f0c51a', '3a0718dfd98d7651',
  '917ba2da42d56b20', '30fd089c1f097419', 'b1c2a295debbdf47', 'd98d1b98c6587990',
  'ec5f7a31904f1322', 'e285a83f2ea1986f', 'ddd797ab0a89a1b1', '19826caa1a149338',
  'd15106b119b914be', '20dd1b679a01a6da', '016feecf5e279801', 'e3c56828bf8b2ab6',
  '25ad64dc432281c7', '41ba92b4810eb215', '752a6b72dbc676ba', '572d41f59131a3ab',
  '49ae0891bf5dd124', 'e1cc546f9a866e41', '1c2e3633be3cedbf', '6947e0580d036cd1',
  '1180c254d111e998', '3a800e24b9ee1069', 'df4e8e119359e7c9', '19fdc95b1baa47ed',
  '596b099e4b4c80dd'
) -join ','
# Copy the complete ticket 08 report into the worktree as .fallow/mutation/13-reference.json.
# Use the pre-ticket test contents at bf129db and ticket test contents at 42f25e4.
# Set $phase to 'before' with the pre-ticket tests and 'after' with the ticket tests.
./node_modules/.bin/fallow.cmd mutation --recheck --report .fallow/mutation/13-reference.json --mutant $ids --config .fallow-mutation.json --runner-config vitest.config.ts --concurrency 4 --time-budget 8m --setup-timeout 4m --format json --output-file ".fallow/mutation/13-target-$phase.json"
```

| File | Before killed | Before survived | After killed | After survived |
| --- | ---: | ---: | ---: | ---: |
| `src/client/thinking-controls.tsx` | 0 | 2 | 2 | 0 |
| `src/domain/thinking.ts` | 0 | 16 | 10 | 6 |
| `src/server/thinking-store.ts` | 0 | 6 | 4 | 2 |
| `src/server/thinking.ts` | 0 | 4 | 3 | 1 |
| `src/server/workflow-store.ts` | 0 | 1 | 1 | 0 |
| **Total** | **0** | **29** | **20** | **9** |

The before run completed in 336.9 seconds. The after run recorded all 29 outcomes in 198.7 seconds. Both runs had zero baseline failures, unsettled selected results, and cache hits. Fallow marked the after report partial with `worktree-changed` because commit `42f25e4` recorded the two already-present test files during the run, changing their Git status. Their contents stayed fixed. The two test files were the only paths flagged. Both reports identify `src/client/action-menu.tsx` as stale relative to the reference, outside the selected IDs.

| Representative ID | Outcome | Observable regression |
| --- | --- | --- |
| `4272e3d6146c462d` | Survived → killed | Rejects an otherwise valid result at exactly 24,000 characters. |
| `e285a83f2ea1986f` | Survived → killed | Accepts a result labeled for a different Thinking run. |
| `41ba92b4810eb215` | Survived → killed | Fails to return a conflict for a decision before there is a proposal. |
| `49ae0891bf5dd124` | Survived → killed | Reuses the same Thinking request for a different Capture. |
| `3a800e24b9ee1069` | Survived → killed | A confirmed launch remains in the starting state on the public read. |
| `df4e8e119359e7c9` | Survived → killed | Includes a Reflection among the Captures when reopening the Topic. |
| `19fdc95b1baa47ed` | Survived → killed | Omits the proposed task link from a completion proposal. |

Confirmed red → green in Vitest for the result size boundary, Reflection/Capture separation, and completion proposal link by applying each representative change locally and restoring the original source before rerunning.

The selected survivors include JSON object guards whose downstream handling still leaves the proposal empty (`5b71e15569912d73`, `e3f73c1592f0c51a`, `3a0718dfd98d7651`), text validation after an earlier invalid turn (`ddd797ab0a89a1b1`), and completion payload changes still rejected by task eligibility (`016feecf5e279801`, `20dd1b679a01a6da`). Retry responses (`752a6b72dbc676ba`, `1180c254d111e998`) and an early decision replay check (`25ad64dc432281c7`) also survived the after run. The related-Capture Topic-existence guard (`70c33be9f3900b36`) and the other original survivors outside the 29 selected IDs await integrated verification.

### Build, Vitest, and Health

The build passed on `42f25e4`. After merging integration tip `03002dc` into the ticket branch, all 205 Vitest tests passed across 24 files on `790562f`. V8 measured 84.49% lines and 78.13% branches. Fallow Health exited 0 with zero findings. Istanbul coverage matched 719 functions and all 59 coverage input files. Thresholds were 20 cyclomatic complexity, 15 cognitive complexity, 30 CRAP, and 60 lines.

```powershell
npm run build
npm test -- --maxWorkers=2 --coverage '--coverage.include=src/**/*.{ts,tsx}' --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/13-merged-coverage
./node_modules/.bin/fallow.cmd health --coverage .fallow/13-merged-coverage/coverage-final.json --format json --output-file .fallow/13-merged-health.json
```

Production sources, project-wide mutation scope and scoring, and Health thresholds are unchanged. The integrated project-wide mutation gate remains in ticket 08.
