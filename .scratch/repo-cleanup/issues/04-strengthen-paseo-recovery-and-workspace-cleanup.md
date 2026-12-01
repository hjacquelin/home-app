# 04: Strengthen Paseo recovery and workspace cleanup

**What to build:** Keep run recovery reliable after disconnects and ensure permanent Topic deletion archives only eligible Paseo workspaces.

**Blocked by:** 01 Establish the cleanup baseline.

**Status:** resolved

- [x] Address Health findings and meaningful survivors in timeline replay, reconnect reconciliation, and workspace archival and retry.
- [x] Use the real Home adapter with a fake SDK client for host, workspace, and timeline guarantees. Verify Home’s recovery and retry behavior through the existing API seams.
- [x] Record the scoped Health and targeted mutation results, including the remaining survivors and uncovered mutants relevant to these behaviors.

[Source spec](../spec.md)

## Verification

The scope includes SDK observation and timeline replay, local result-file reads, the recovery path in `ai-runs.ts`, and durable workspace archival. In `ai-runs.ts`, ticket 03 owns the shared observation handler's ordinary report flow and ticket 05 owns the draft route and publication handler.

- The real adapter with a fake SDK client exercises timeline replacement, backward pagination, cursor and epoch checks, transcript workspace identity, canonical user-message correlation, snapshot status, and retry after a failed transcript read.
- Fastify and SQLite tests exercise uncertain dispatch, restart recovery, result-file validation, and durable archival retries. The archival test supplies two adapters for the same host and checks that only one archives.
- Temporarily reversing the assistant sequence comparison caused replay to return an earlier answer and fail the new test. The restored comparison passed.

```powershell
npm test -- --coverage --coverage.include='src/**/*.{ts,tsx}' --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/cleanup-04-coverage
fallow health --coverage .fallow/cleanup-04-coverage/coverage-final.json --format json --output-file .fallow/cleanup-04-health.json
$env:HOME_TEST_CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
npm run test:e2e
```

Node v24.22.3, Vitest and V8 coverage 5.1.1, and Fallow 3.48.0. Before merging the integration tip, all 101 Vitest tests passed across 15 files and all 24 Playwright tests passed. V8 measured 60.79% statements, 54.02% branches, 59.35% functions, and 63.87% lines project-wide. Fallow Health reported **zero ticket 04 findings**, down from 10 in ticket 01. The project gate exited 1 with 48 findings, down from 58. The three remaining `ai-runs.ts` findings are in the shared observation handler, draft publication handler, and draft launch route.

After merging integration tip `70d4c61` in `52094e6`, all 171 Vitest tests passed across 19 files. The build and all 25 Playwright tests passed. V8 measured 74.52% statements, 70.02% branches, 73.88% functions, and 78.25% lines project-wide. The merged report is `.fallow/cleanup-04-merged-health.json` and uses `.fallow/cleanup-04-merged-coverage/coverage-final.json`. Health still reported zero ticket 04 findings and exited 1 with 20 findings assigned to other tickets.

### Targeted mutation

Both completed reports used the existing Vitest runner and `.fallow-mutation.json`. They had zero pending mutants, timeouts, flaky results, runtime errors, and baseline failures.

| Target | Killed | Survived | Uncovered | Confirmed kill rate | Mutant coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| Transcript after adding forward paging cases | 147 | 41 | 2 | 78.19% | 98.95% |
| Recovery boundary lines | 24 | 11 | 0 | 68.57% | 100% |

The boundary run selected five lines covering session-address confirmation, SDK snapshot identity and lifecycle revision, result-file metadata and UTF-8 checks, and workspace host deduplication. The reports and the line selection are in the ticket 04 worktree.

```powershell
fallow mutation src/server/paseo-transcript.ts --config .fallow-mutation.json --allow-dirty --concurrency 4 --format json --output-file .fallow/mutation/cleanup-04-transcript.json
fallow mutation --diff-file .fallow/cleanup-04-guards.diff --config .fallow-mutation.json --allow-dirty --concurrency 2 --format json --output-file .fallow/mutation/cleanup-04-guards.json
```

The existing baseline reported 67 transcript kills, 50 survivors, and 58 uncovered mutants. The completed boundary run killed `55dc806f5f03874f`, the current counterpart of baseline survivor `d98c4940c44cd00b`, by detecting two adapters archiving work for the same host. The uncertain-launch test killed removal of the session-address check (`df30994fa4b91279`). Separate cases killed accepting another workspace's snapshot (`603c7f9b52f6f92b`) and decoding malformed UTF-8 as replacement characters (`357598c0c1278df7`).

- Boundary survivors include bypassing the first `!observing` check (`88c2e9a093c54cbd`, the current counterpart of baseline survivor `0d1c38c5b12e31e2`), removing optional chaining on the refreshed snapshot (`29caebe38aa83ea9`), and changing the exact file-size boundary (`684fcaeb9ae3dcc4`). Later stop checks still gate emitted observations.
- Forward paging caught early termination (`5f585adbba426e63`) and a removed stalled-cursor guard (`9001f84e880a2753`). Remaining survivors include server reset handling (`29ebae4944715daf`) and treating an earlier cursor as progress (`080c611c8d375dd7`).
- The two uncovered transcript mutants are the default user-message inclusion flag (`edc669e8e91cd9e9`) and the assistant-sequence fallback on one side of the final sort (`5691216bd6c7b6a0`).

### Exploratory mutation reports

`.fallow/mutation/cleanup-04.json` is partial. Tests changed during the run, and three restarted Vitest baseline checks used test names that had been replaced. The scoped SDK functions had 133 kills, 36 survivors, and six uncovered across `sync`, `subscription`, `recordSuccess`, `snapshotObservation`, and `archiveWorkspace`. The workspace cleanup file had 26 kills, 19 survivors, and one timeout. The result-file module had 51 kills, 35 survivors, and three uncovered mutants, including canonical parent path and descriptor size checks. These counts describe the exploratory snapshot.

`.fallow/mutation/cleanup-04-recovery.json` is partial because the worktree changed during the run. The file selection included all of `ai-runs.ts`. In the ticket 04 recovery functions, the report lists 71 killed, 33 survived, 13 flaky, and two uncovered mutants. The completed line-targeted report verifies the recovered session-address guard.
