# 12: Assert Wayfinder tracker and relink behavior

**Status:** resolved

`wayfinder.ts` has 119 survivors and `wayfinder-tracker.ts` has 59. Start with `trackerMarkdown` (`dcbbe00b0f5fa5d8`), `trackerMap` (`830817be2fb1837b`), and relink (`a27b9b4ef00ad72e`).

Use the existing Wayfinder API scenarios to exercise valid and malformed tracker documents, verify relink preserves the source Capture association, and check reopened map and ticket links.

- [x] Add focused assertions at the existing Vitest seams and demonstrate that they fail for representative behavior-changing mutants.
- [x] Record focused before/after status counts and remaining tested gaps for the selected files. Preserve the existing project-wide mutation scope and both gates.

[Verification findings](08-verify-integrated-cleanup-gates.md)

## Evidence

The Wayfinder tests use the existing Fastify API seam with Fake Paseo, SQLite, and local tracker fixtures. They cover malformed tracker documents, the inclusive UTF-8 byte limit, relink eligibility, and reopening the replacement map and child ticket while preserving the original Capture association. The checkout replacement case preserves the map file itself so that it exercises checkout identity independently of file identity.

Focused Vitest passed 8 tests. The full Vitest coverage run passed 199 tests across 24 files, with 83.52% line coverage and 76.38% branch coverage. Fallow Health 3.48.0 exited 0 with no findings, Istanbul coverage matched to 719 functions and all 59 input files, and unchanged limits of 20 cyclomatic complexity, 15 cognitive complexity, 30 CRAP, and 60 lines. The build passed.

```powershell
./node_modules/.bin/vitest.cmd run src/server/wayfinder.test.ts src/client/wayfinder.test.ts
npm test -- --coverage --coverage.include='src/**/*.{ts,tsx}' --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/ticket12-coverage
./node_modules/.bin/fallow.cmd health --coverage .fallow/ticket12-coverage/coverage-final.json --format json --output-file .fallow/ticket12-health.json
npm run build
```

### Bounded mutation checks

The paired runs used production sources from `bf129db`. The original checkout's ticket 08 report from `fbb867a` at `.fallow/mutation/cleanup-final.json` was copied to this worktree as `.fallow/ticket12-full-reference.json`. Its two file slices reported the following counts. All other statuses were zero.

| File | Killed | Survived | Timeout | Flaky | No coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| `src/server/wayfinder-tracker.ts` | 84 | 59 | 0 | 2 | 6 |
| `src/server/wayfinder.ts` | 224 | 119 | 6 | 2 | 53 |

An initial file-scoped baseline hit its time limit with 17 killed, 12 survived, 1 timeout, 59 no coverage, and 466 pending. The paired rechecks below use the same explicit IDs from the ticket 08 report so the counts compare the same changes under the original Vitest configuration and existing result cache. The runs used Fallow 3.48.0, Vitest 5.1.1, and Node 24.22.3. Counts below come from `recheck.mutants`, because Fallow retains earlier results for other mutants in the JSON.

```powershell
./node_modules/.bin/fallow.cmd mutation src/server/wayfinder.ts src/server/wayfinder-tracker.ts --config .fallow-mutation.json --allow-dirty --concurrency 4 --time-budget 4m --format json --output-file .fallow/ticket12-before.json
$ids = @(
  'dcbbe00b0f5fa5d8', '830817be2fb1837b', 'a27b9b4ef00ad72e', '236c4e021c23fe68',
  '3a982cb158fac51d', '7a4c850f84533fba', '049d8b19c6af8b45', '81b1d985fe91ae46',
  '250368deca817665', '85691b22319f60ce', '387cea1b0aa022a5', '77c3bb7d70eca9da',
  'd552430f8c549fd0', 'f17f5b72f37e3952', '93fae7b6e50fd542', '0bc893f93251b5e4',
  '0db01c2593c5ee90', '2959f45b0bfe084f', '3013fe3f17b7dcbc', '9e13e99f5d4ad84e',
  'a9ff50850a1a2453', 'd1fa3e2dd5d27efe', '92e01c832ffe327c', '0eea689c408d6eb7',
  'a2dc6ea16a4a4c3d', 'e97234ca40986030', '1408e9311cb8851f', '7f8a365bcac5eb19',
  '3926474a07a811a3', '57e6be3cd1d5e4ab'
) -join ','
./node_modules/.bin/fallow.cmd mutation --recheck --report .fallow/ticket12-full-reference.json --mutant $ids --config .fallow-mutation.json --concurrency 4 --time-budget 4m --format json --output-file .fallow/ticket12-target-before.json
./node_modules/.bin/fallow.cmd mutation --recheck --report .fallow/ticket12-full-reference.json --mutant $ids --config .fallow-mutation.json --concurrency 4 --time-budget 4m --format json --output-file .fallow/ticket12-target-after.json
./node_modules/.bin/fallow.cmd mutation --recheck --report .fallow/ticket12-full-reference.json --mutant $ids --config .fallow-mutation.json --concurrency 8 --time-budget 8m --format json --output-file .fallow/ticket12-target-after-retry.json
```

The before run completed in 204 seconds with 5 cache hits. The first after run hit its time limit with 4 killed, 3 survived, and 23 pending. The retry completed in 200 seconds with 7 cache hits. The completed pair had zero baseline failures, runner errors, runtime errors, timeouts, flaky results, and pending entries among the selected IDs.

| File | Before killed | Before survived | After killed | After survived |
| --- | ---: | ---: | ---: | ---: |
| `src/server/wayfinder-tracker.ts` | 0 | 21 | 17 | 4 |
| `src/server/wayfinder.ts` | 0 | 9 | 7 | 2 |
| **Total** | **0** | **30** | **24** | **6** |

| Representative ID | Outcome | Observable behavior |
| --- | --- | --- |
| `830817be2fb1837b` | Killed | Relink rejects a non-string tracker path with 400. |
| `77c3bb7d70eca9da`, `a9ff50850a1a2453` | Killed | The map heading starts its own line and the map label has no suffix. |
| `3926474a07a811a3`, `7f8a365bcac5eb19` | Killed | Relink rejects invalid UTF-8 and accepts a valid map of exactly 512,000 bytes. |
| `a27b9b4ef00ad72e` | Killed | Relink returns 404 for an unknown exploration. |
| `236c4e021c23fe68`, `85691b22319f60ce` | Killed | An archived Topic cannot be relinked and its unavailable document omits the relink action. |
| `049d8b19c6af8b45` | Killed | An explicit no-map result cannot be replaced. |
| `dcbbe00b0f5fa5d8` | Survived | The later checkout check still rejects the stable replacement fixture when the early check is removed. |

The other tested survivors affect overlapping file checks (`0eea689c408d6eb7`, `92e01c832ffe327c`), heading separator matching (`d552430f8c549fd0`), loading Spec metadata on a child request (`387cea1b0aa022a5`), and an inner relink validation condition (`250368deca817665`). The reference baseline listed another 38 tracker survivors and 110 Wayfinder survivors outside the explicit recheck, including file identity checks and exploration acceptance, dispatch, and recovery. Their status awaits integrated verification in ticket 08.
