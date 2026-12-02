# 14: Assert Paseo recovery and report results

**Status:** resolved

`paseo-sdk.ts` has 57 survivors, `paseo-transcript.ts` has 41, and `paseo-result-file.ts` has 34. Start with `subscription` (`78b9b6db72d78a5f`), `finalMessages` (`a08d94f4d71982f6`), and `readResult` (`d39ea593a3340b59`).

Use the real adapter with the fake SDK client and existing API fixtures to assert reconnect replay, correlated result selection, and terminal report state for valid, stale, and malformed results. Use the existing archival API cases for eligible-workspace retry behavior.

- [x] Add focused assertions at the existing Vitest seams and demonstrate that they fail for representative behavior-changing mutants.
- [x] Record focused before/after status counts and remaining tested gaps for the selected files. Preserve the existing project-wide mutation scope and both gates.

[Verification findings](08-verify-integrated-cleanup-gates.md)

## Evidence

The test changes start at integration revision `03002dc`. The real adapter with the fake SDK client verifies reconnect and replacement without recovery callbacks, subscription loss, and selection of correlated reports across continuous, replaced, and interrupted timeline history. The Fastify recovery fixture checks both inclusive publication boundaries, stale and late sidecars, and one pending report across repeated restarts. The same suite exercises malformed payloads and invalid UTF-8. The Topic deletion API checks that a restarted worker attempts archival promptly on the owning host and keeps the entry pending after failure.

Direct red probes failed when the previous epoch's messages leaked into the replay, when the completion bound excluded a report published exactly at completion, and when the startup archival attempt was removed. The original source passed the relevant suites. The exact reconnect mutation was confirmed separately by the Fallow recheck.

Vitest 5.1.1 on Node 24.22.3 passed all 212 tests with 84.45% line and 77.80% branch coverage on the ticket branch before merging integration. Fallow Health 3.48.0 exited 0 with zero findings across 1,178 functions and matched all 59 Istanbul input files. Thresholds were 20 cyclomatic complexity, 15 cognitive complexity, 30 CRAP, and 60 lines. The build passed.

```powershell
vitest run src/server/paseo-sdk.test.ts src/server/ai-recovery.test.ts src/server/ai-runs.test.ts src/server/topic-deletion.test.ts
npm test -- --coverage "--coverage.include=src/**/*.{ts,tsx}" --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/ticket14-coverage
fallow health --coverage .fallow/ticket14-coverage/coverage-final.json --format json --output-file .fallow/ticket14-health.json
npm run build
```

### Scoped mutation comparison

The before statuses come from the original checkout's `.fallow/mutation/cleanup-final.json`, copied into this worktree for read-only reference. Fallow 3.48.0 rechecked only the selected IDs with the existing Vitest configuration and result cache. The first run recorded six kills, two survivors, and three pending. The second returned two kills and one survivor for the pending IDs. Both runs reported paths scope and zero baseline failures and runner errors. Both reports record a time-budget stop, and all 11 selected IDs have a verdict across the two reports.

| Source file | Baseline killed / survived / timeout / flaky / no coverage | Selected before | Selected after | Other baseline tested gaps |
| --- | --- | --- | --- | --- |
| `paseo-sdk.ts` | 182 / 57 / 2 / 0 / 88 | 3 survived | 3 killed | 54 survivors, 2 timeouts |
| `paseo-transcript.ts` | 147 / 41 / 0 / 0 / 2 | 3 survived | 1 killed, 2 survived | 38 survivors |
| `paseo-result-file.ts` | 51 / 34 / 0 / 1 / 3 | 4 survived | 3 killed, 1 survived | 30 survivors, 1 flaky |
| `workspace-cleanup.ts` | 27 / 14 / 1 / 4 / 0 | 1 survived | 1 killed | 13 survivors, 1 timeout, 4 flaky |

- Adapter kills `78b9b6db72d78a5f`, `762f12b3b92c78e9`, and `4d161f33ec16c442` cover reconnect without callbacks and the observation after subscription loss.
- Transcript kill `d361925e0ae00255` prevents continuing to deliver a report from the previous epoch. Survivors `a08d94f4d71982f6` and `08c404e8f05ee1ee` skip clearing partial catch-up messages before falling back to the tail. The later epoch check still clears those messages when the cursor is missing.
- Report kills `672ca97b8fc7ca73`, `5753c9869d99dcc4`, and `b1cb1c1df7e6ab96` cover exact start, exact completion, and late publication. Survivor `d39ea593a3340b59` removes the check that the opened file still matches the earlier stat. The API fixtures exercise stable files and leave the between-stat-and-open race unmeasured.
- Archival kill `c023a8f9622ccd13` detects losing the startup retry for an eligible workspace.

The selected denominator was 11 in both comparisons, with confirmed kills rising from 0 to 8. Project-wide scope, scoring, and Health settings are unchanged. Ticket 08 owns the next project-wide measurement.

```powershell
fallow mutation --recheck --report .fallow/ticket14-reference.json --mutant 78b9b6db72d78a5f,a08d94f4d71982f6,08c404e8f05ee1ee,d361925e0ae00255,762f12b3b92c78e9,4d161f33ec16c442,672ca97b8fc7ca73,5753c9869d99dcc4,b1cb1c1df7e6ab96,d39ea593a3340b59,c023a8f9622ccd13 --config .fallow-mutation.json --concurrency 4 --time-budget 150s --format json --output-file .fallow/ticket14-recheck.json
fallow mutation --recheck --report .fallow/ticket14-reference.json --mutant d39ea593a3340b59,672ca97b8fc7ca73,c023a8f9622ccd13 --config .fallow-mutation.json --concurrency 4 --time-budget 150s --format json --output-file .fallow/ticket14-recheck-pending.json
```
