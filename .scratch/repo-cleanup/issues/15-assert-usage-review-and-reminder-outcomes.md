# 15: Assert Usage Review and reminder outcomes

**Status:** resolved

`usage-review.ts` has 47 survivors and 7 timeouts. `reminders.ts` has 12 survivors and 5 timeouts. Start with follow-up task creation (`9876f376abfabd83`) and inspect reminder timeouts such as `f2bf88ea36bf6cb9`.

Through existing Usage Review API and reminder tests, assert that only accepted follow-ups become tasks, shared context follows the user selection, and due reminders respect timing and deduplication. Use controlled time at the reminder seam.

- [x] Add focused assertions at the existing Vitest seams and demonstrate that they fail for representative behavior-changing mutants.
- [x] Record focused before/after status counts and remaining tested gaps for the selected files. Preserve the existing project-wide mutation scope and both gates.

[Verification findings](08-verify-integrated-cleanup-gates.md)

## Evidence

The existing Fastify API tests use isolated SQLite and Fake Paseo to verify that the confirmed preview shares only the selected Capture and Reflections, and that malformed, empty, missing, and unknown follow-up selections leave both Topics unchanged. The accepted follow-up is still created just once. The reminder tests use controlled time and a fake push service to verify that both Retry-After formats survive restart, send at the due check, and stay quiet at the next check. They also verify that reminders cannot be enabled without a configured push service.

The original checkout's ticket 08 report at `.fallow/mutation/cleanup-final.json` recorded 143 killed, 47 survived, 7 timeout, and 22 no coverage for `src/server/usage-review.ts`, and 80 killed, 12 survived, 5 timeout, and 3 no coverage for `src/server/reminders.ts`. It was copied locally as `.fallow/ticket15-reference.json` for paired rechecks. The runs used Node 24.22.3, Vitest 5.1.1, and Fallow 3.48.0. Offline npm installation failed on a missing cache entry for `xmlchars`, so the installed dependencies were copied into the ticket worktree from the original checkout.

```powershell
$ids = @(
  '9876f376abfabd83', 'a41a3535eecf5f8a', '62f3d32b6b37ff4c',
  'c291dcd4b770aa76', '0161ed4fbdf3ccf9', '52ffc54fc0640329',
  'df95704c48a92bd5', '8148a3f3da2bcbf0', 'f2bf88ea36bf6cb9'
) -join ','
./node_modules/.bin/fallow.cmd mutation --recheck --report .fallow/ticket15-reference.json --mutant $ids --config .fallow-mutation.json --concurrency 4 --time-budget 4m --format json --output-file .fallow/ticket15-before.json
./node_modules/.bin/fallow.cmd mutation --recheck --report .fallow/ticket15-reference.json --mutant $ids --config .fallow-mutation.json --concurrency 4 --time-budget 4m --format json --output-file .fallow/ticket15-after-clean.json
```

The before run on `33dfee0` completed in 177 seconds with zero cache hits. The first after run reported the same nine statuses as the clean recheck, but was marked partial because the test commit changed the worktree status during the run. The clean after run on `ccbc4da` (including integration tip `03002dc`) completed in 95 seconds with eight cache hits. The completed runs had zero baseline failures, runner errors, or pending selected mutants. Counts use the raw status in `recheck.mutants`, which keeps timeouts out of confirmed kills.

| Selected file | Before killed | Before survived | Before timeout | After killed | After survived | After timeout |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `src/server/usage-review.ts` | 0 | 5 | 0 | 4 | 1 | 0 |
| `src/server/reminders.ts` | 0 | 3 | 1 | 2 | 1 | 1 |
| **Total** | **0** | **8** | **1** | **6** | **2** | **1** |

- `9876f376abfabd83` was killed by exercising follow-up creation against an unknown review. `a41a3535eecf5f8a`, `62f3d32b6b37ff4c`, and `c291dcd4b770aa76` were killed by exercising requests with a missing body, invalid selection shape, or empty selection.
- `52ffc54fc0640329` was killed by exercising an absolute Retry-After date later than the minimum retry delay. `8148a3f3da2bcbf0` was killed by exercising the unavailable push service.
- `0161ed4fbdf3ccf9` survived because the later review-membership check still rejects the malformed task ID. `df95704c48a92bd5` survived because removing the leading numeric regex anchor does not affect the tested delay or HTTP-date forms. `f2bf88ea36bf6cb9` still times out when the invalid-subscription handler skips sending its response.
- Outside the nine-ID recheck, the reference report still lists 42 Usage Review survivors and 7 timeouts, including launch/session handling and the activity window, plus 9 reminder survivors and 4 timeouts, including endpoint validation and shutdown behavior. These counts describe the reference report. Ticket 08 owns the next project-wide measurement.

Focused Vitest passed all 28 tests. Fresh full-suite Vitest coverage on `ccbc4da` passed all 206 tests in 24 files and measured 84.45% lines and 77.84% branches. Fallow Health exited 0 with zero findings. Istanbul coverage matched 719 functions and all 59 input files. Thresholds were 20 cyclomatic complexity, 15 cognitive complexity, 30 CRAP, and 60 lines.

```powershell
./node_modules/.bin/vitest.cmd run src/server/usage-review.test.ts src/server/reminders.test.ts
npm test -- --coverage --coverage.include='src/**/*.{ts,tsx}' --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/ticket15-coverage
./node_modules/.bin/fallow.cmd health --coverage .fallow/ticket15-coverage/coverage-final.json --format json --output-file .fallow/ticket15-health.json
```
