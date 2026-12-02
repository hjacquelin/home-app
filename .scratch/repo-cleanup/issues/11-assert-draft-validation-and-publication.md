# 11: Assert Initiative draft validation and publication

**Status:** resolved

`ticket-drafting.ts` has 113 survivors. Start with `proposalPayload` (`e06e41139072df56`), `validTicketMarkdown` (`60f20f63fb281c4f`), and `publishApprovedDraft` in `ai-runs.ts` (`5a49397b2356010b`, 21 unresolved tested outcomes in the function).

Through the Initiative draft API and fake Paseo adapter, verify malformed proposals cannot publish, stale approvals cannot publish a different revision, and publication requires verified draft-host identity. Assert the resulting tracker writes and API state.

- [x] Add focused assertions at the existing Vitest seams and demonstrate that they fail for representative behavior-changing mutants.
- [x] Record focused before/after status counts and remaining tested gaps for the selected files. Preserve the existing project-wide mutation scope and both gates.

[Verification findings](08-verify-integrated-cleanup-gates.md)

## Verification

The tests drive the Initiative draft API, deliver turns through the fake Paseo adapter, and check report availability and tracker contents. Invalid proposal cases use the matching approval command for the rejected payload so that a hash mismatch cannot hide accidental acceptance. Approval cases check stale, assistant-only, canceled, and non-standalone replies, then verify the exact two-ticket publication after valid approval. Recovery cases check that a saved proposal stays unpublished until approval arrives through the original verified host.

Verification ran on `03002dc` with the ticket's test changes, using Node 24.22.3, Vitest 5.1.1, and Fallow 3.48.0. The offline npm cache lacked a required tarball, so the worktree used a local copy of an installed dependency tree from a sibling worktree with a matching lockfile.

- The five focused Vitest files passed all 69 tests.
- Full Vitest coverage passed 223 tests in 24 files and measured 84.41% line coverage and 77.72% branch coverage.
- Fallow Health exited 0 with zero findings in 1,188 functions. Istanbul coverage matched all 59 input files and 719 functions. Thresholds were 20 cyclomatic complexity, 15 cognitive complexity, 30 CRAP, and 60 lines.

```powershell
vitest run src/server/ticket-drafting.test.ts src/server/initiative.test.ts src/server/draft-projects.test.ts src/server/ai-runs.test.ts src/server/ai-recovery.test.ts
npm test -- --coverage '--coverage.include=src/**/*.{ts,tsx}' --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/ticket11-coverage
fallow health --coverage .fallow/ticket11-coverage/coverage-final.json --format json --output-file .fallow/ticket11-health.json
```

### Scoped mutation evidence

The before statuses come from the original checkout's completed `.fallow/mutation/cleanup-final.json` report, copied to `.fallow/ticket11-reference.json` in this worktree. The full baseline for `ticket-drafting.ts` was 134 killed, 113 survived, 13 no coverage, and 53 pruned. The full baseline for `ai-runs.ts` was 307 killed, 121 survived, 7 timeout, 44 flaky, and 34 no coverage. Only the selected IDs were rechecked.

| Selected IDs by file | Before | After |
| --- | --- | --- |
| `src/server/ticket-drafting.ts` | 8 survived | 6 killed, 2 survived |
| `src/server/ai-runs.ts` | 3 survived, 1 flaky | 4 killed |
| Total | 11 survived, 1 flaky | 10 killed, 2 survived |

- `d31268b37e2505b4` and `ac6d5658ee6df7bf` loosen run and agent identity in a proposal. `60f20f63fb281c4f` lets inline hashes end the metadata before a duplicate status, and `d9703344c219ac25` accepts duplicate dependency fields.
- `7eb3994bf6d9b7c6` rejects a valid earlier-ticket dependency. `4313eda5fcbf4002` corrupts CRLF normalization, which breaks approval and publication of the exact proposal.
- `5a49397b2356010b` allows recovery to publish a saved draft without approval. `9f7e3efb4c156100` and `08be188ee1dcff8a` change the publication report users receive. `9d63cc474ec15480` bypasses the recovered host identity check and lets a replacement host deliver approval.

The two selected survivors were `e06e41139072df56`, which drops the null/empty-message guard, and `c6de7816e8b94481`, which drops the Markdown string-type guard. Downstream parsing or observation error handling still prevents those inputs from publishing. The baseline has 105 more unselected survivors in `ticket-drafting.ts` and 118 more in `ai-runs.ts`. Within `publishApprovedDraft`, 17 survivors and one timeout from the baseline were outside this selection. The checks provide evidence for the selected IDs, and ticket 08 owns the integrated gate measurement.

The first two rechecks stopped at their time budgets. The second selected only the first run's six pending IDs. The standalone host check completed the one remaining ID. Each used the existing Vitest runner and mutation config and reported zero baseline failures and runner errors.

```powershell
fallow mutation --recheck --report .fallow/ticket11-reference.json --mutant e06e41139072df56 --mutant 60f20f63fb281c4f --mutant d31268b37e2505b4 --mutant ac6d5658ee6df7bf --mutant c6de7816e8b94481 --mutant d9703344c219ac25 --mutant 7eb3994bf6d9b7c6 --mutant 4313eda5fcbf4002 --mutant 5a49397b2356010b --mutant 9f7e3efb4c156100 --mutant 08be188ee1dcff8a --mutant 9d63cc474ec15480 --config .fallow-mutation.json --concurrency 3 --time-budget 150s --format json --output-file .fallow/ticket11-recheck.json
fallow mutation --recheck --report .fallow/ticket11-reference.json --mutant 9d63cc474ec15480 --mutant 4313eda5fcbf4002 --mutant e06e41139072df56 --mutant d31268b37e2505b4 --mutant ac6d5658ee6df7bf --mutant 60f20f63fb281c4f --config .fallow-mutation.json --concurrency 4 --time-budget 180s --format json --output-file .fallow/ticket11-recheck-pending.json
fallow mutation --recheck --report .fallow/ticket11-reference.json --mutant 9d63cc474ec15480 --config .fallow-mutation.json --concurrency 1 --time-budget 90s --format json --output-file .fallow/ticket11-recheck-host.json
```
