# 09: Make AI run and API mutation outcomes repeatable

**Status:** resolved

`ai-runs.ts` has 44 flaky and 7 timed-out mutants. `app.ts` has 22 flaky and 21 timed-out mutants. Start with `reconcile` (`516a1c23417fb14e`) and the request hook (`8fffb1db25c09faa`).

Use existing Fastify integration fixtures to assert terminal run state across reconnect and request outcomes. Control fixture clocks or completion signals and clean up workers between tests. Repeat focused mutation runs to distinguish a reproducible test failure from a timeout or inconsistent result. Preserve production timeouts and runner configuration.

- [x] Add focused assertions at the existing Vitest seams and demonstrate that they fail for representative behavior-changing mutants.
- [x] Record focused before/after status counts and remaining tested gaps for the selected files. Preserve the existing project-wide mutation scope and both gates.

[Verification findings](08-verify-integrated-cleanup-gates.md)

## Evidence

The test changes start from integration revision `bf129db`. The Capture fixture checks that API responses carry `Cache-Control: no-store`, cross-origin browser writes leave the Library empty, and same-origin and headerless writes still work. The recovery fixture drains the fake adapter's startup work before checking the task and pending reports. An explicit non-report turn leaves the task open across replays even with a valid sidecar. A sidecar accepted during its completed turn leaves the task done and queues its report.

- Red–green at the existing Fastify seams. Applying `8fffb1db25c09faa` in the ticket worktree made the blocked Capture return 201 instead of 403. Applying `dc552a4a87bed62e` marked the reconnecting task done instead of leaving it open. Each focused test passed with the original code restored. The relevant Vitest files passed all 39 tests.
- All 200 Vitest tests passed with measured V8 coverage of 83.52% lines and 76.26% branches. Fallow Health 3.48.0 exited 0 with zero findings across 1,160 functions and matched 59 of 59 coverage input files. Thresholds stayed at 20 cyclomatic complexity, 15 cognitive complexity, 30 CRAP, and 60 lines. The build passed.

```powershell
vitest run src/server/ai-recovery.test.ts src/server/ai-runs.test.ts src/server/capture.test.ts
npm test -- --coverage "--coverage.include=src/**/*.{ts,tsx}" --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/ticket09-coverage
fallow health --coverage .fallow/ticket09-coverage/coverage-final.json --format json --output-file .fallow/ticket09-health.json
npm run build
```

### Mutation results

Fallow 3.48.0 used Vitest 5.1.1 on Node 24.22.3 with the existing mutation config and result cache enabled. The original checkout's `.fallow/mutation/cleanup-final.json` supplied the before statuses. No project-wide mutation run was started.

| Baseline file | Killed | Survived | Timeout | Flaky | No coverage | Pruned |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `src/server/ai-runs.ts` | 307 | 121 | 7 | 44 | 34 | 0 |
| `src/server/app.ts` | 125 | 18 | 21 | 22 | 29 | 62 |

An exploratory file-scoped baseline was bounded to 45 covered mutants and 100 seconds. It returned 7 killed, 2 survived, 63 no coverage, 62 pruned, and 656 pending. A pre-change diff-scoped run restricted to `ai-runs.ts:202–245` and `app.ts:44–51` returned 4 survived, 7 no coverage, 2 pruned, and 96 pending at the same time budget. These partial runs left the representative IDs pending. An exploratory post-change target matrix overlapped local coverage dependency installation and a ticket edit, which caused baseline errors and a changed-worktree flag. Acceptance evidence uses the original statuses and the isolated selective recheck instead.

The first recheck selected seven IDs and returned four killed, one timeout, and two pending. The second recheck selected the two pending IDs and killed both. Neither recheck recorded baseline failures or runner errors. The table compares only the explicitly selected IDs.

| Selected file | Before | After |
| --- | --- | --- |
| `src/server/ai-runs.ts` | 2 survived, 1 flaky | 2 killed, 1 timeout |
| `src/server/app.ts` | 3 survived, 1 flaky | 4 killed |

- AI recovery killed `dc552a4a87bed62e` and `c37a4a63f2445c43`. Both incorrectly allow an explicit non-report turn to complete the task from a sidecar.
- The Capture test killed `8fffb1db25c09faa`, `1aaa996ee3eedce5`, `606c71d6e3e1a584`, and `1875506bfd20d4d3`. These change API hook scope, cache policy, write rejection, or cross-site GET handling.
- Reconcile guard `516a1c23417fb14e` changed from flaky to timeout. A direct Vitest probe with that mutant passed the 29 AI recovery and run tests. Launch routes and startup already guard access to reconcile when configuration is absent. This mutant remains a measured gap, alongside unselected survivors and unstable rows in the baseline files.

Reports and the read-only baseline copy are under `.fallow/` in this worktree. The project-wide selection, scoring, and both gates remain as defined in the spec. Ticket 08 owns the integrated project-wide measurement.

```powershell
fallow mutation --recheck --report .fallow/ticket09-reference.json --mutant dc552a4a87bed62e --mutant c37a4a63f2445c43 --mutant 1aaa996ee3eedce5 --mutant 606c71d6e3e1a584 --mutant 1875506bfd20d4d3 --mutant 8fffb1db25c09faa --mutant 516a1c23417fb14e --config .fallow-mutation.json --concurrency 4 --time-budget 150s --format json --output-file .fallow/ticket09-recheck.json
fallow mutation --recheck --report .fallow/ticket09-reference.json --mutant 606c71d6e3e1a584 --mutant 1875506bfd20d4d3 --config .fallow-mutation.json --concurrency 4 --time-budget 150s --format json --output-file .fallow/ticket09-recheck-request.json
```
