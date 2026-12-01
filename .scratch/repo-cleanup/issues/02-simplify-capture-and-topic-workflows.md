# 02: Simplify Capture and Topic workflows

**What to build:** Keep saving Captures, editing and reopening Topics, reading Threads, and managing Archived Topics straightforward while reducing the complexity behind those flows.

**Blocked by:** 01 Establish the cleanup baseline.

**Status:** resolved

- [x] Address Health findings in the Capture and Topic flows, including Thread rendering and archive, restore, and eligible permanent deletion. Preserve existing behavior and persisted records.
- [x] Use focused Vitest assertions for meaningful survivors in the covered Topic and Capture behavior. Run the existing browser scenarios for affected flows.
- [x] Record the scoped Health and targeted mutation results. Leave Paseo workspace archival and retry behavior to ticket 04.

[Source spec](../spec.md)

## Comments

### Changes and behavior

Split shared App route selection, Topic loading and polling, editing, archival, and Thread rendering into smaller units. The refactor preserves the existing API and SQLite data format. The new Vitest integration tests drive the mounted App against an in-memory Fastify instance and cover Capture saving, Topic rename and additions, reopening from the Library, Home Focus task links, archive and restore, and confirmation before permanent deletion. The API assertions cover note validation, retry and conflict handling, and Topic revisit responses.

Added `jsdom@31.0.1` as a development dependency so the existing Vitest runner can measure client interaction coverage and exercise UI mutants. The coverage provider `@vitest/coverage-v8@5.1.1` was installed locally.

### Coverage and Health

Vitest 5.1.1 passed 97 tests in 16 files with fresh V8 coverage. The complete source report measured 71.44% statements, 65.38% branches, 74.27% functions, and 75.63% lines. A busy-host rerun used two workers and a 20-second test timeout at the command line.

```powershell
npm test -- --testTimeout=20000 --maxWorkers=2 --coverage --coverage.include='src/**/*.{ts,tsx}' --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/cleanup-02-coverage
fallow health --coverage .fallow/cleanup-02-coverage/coverage-final.json --format json --output-file .fallow/cleanup-02-health.json
```

Fallow 3.48.0 cleared all 13 baseline findings in App (including Library), Topic Thread, Capture Form, Topic Edit Form, Home Focus, Active Topic Control, and PageLink. The latest report has zero findings in those files and 43 elsewhere, so repository-wide Health still exits 1. Analysis ran with the existing scope and the baseline thresholds of 20 cyclomatic complexity, 15 cognitive complexity, 30 CRAP, and 60 lines.

### Browser verification

The TypeScript and Vite build passed, followed by all 21 selected Chrome scenarios. The first run hit the default 30-second timeout on Wayfinder. The rerun used a 60-second timeout at the command line.

```powershell
$env:HOME_TEST_CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
npm run test:e2e -- --workers=3 --timeout=60000 e2e/capture.spec.ts e2e/topic.spec.ts e2e/focus.spec.ts e2e/personal-workflow.spec.ts e2e/task.spec.ts e2e/initiative.spec.ts e2e/ai-reports.spec.ts e2e/thinking.spec.ts e2e/wayfinder.spec.ts e2e/usage-review.spec.ts
```

### Targeted mutation

Fallow recorded kills for both priority baseline survivors in the scoped `src/server/app.ts` run. A wider targeted run covering Capture and note responses, Thread, and PageLink stalled after recording 18 confirmed kills. Its partial journal is in `.fallow/cleanup-02-ui-mutation-partial.jsonl`.

The focused replay applied six exact baseline mutations individually to `src/server/app.ts` and ran `vitest run src/server/capture.test.ts` for each one. The clean baseline passed all nine tests. All six mutants were killed by assertion failures, with zero survivors, timeouts, or runner errors in this sample. The local replay script and JSON results are `.fallow/cleanup-02-replay-mutants.mjs` and `.fallow/cleanup-02-focused-mutation.json`. The replay restored the original source bytes.

| Baseline survivor | Behavior the test caught |
| --- | --- |
| `a6c421b372d1e752` | Capture retry with different wording reports a conflict. |
| `31bba646ab900eb2` | An unsupported note kind is rejected. |
| `2f90034502194a72` | A blank note is rejected. |
| `8efa5fa2799e2e30` | An invalid note request ID is rejected. |
| `e2b8161819ab249f` | Reusing a note request ID with changed wording reports a conflict. |
| `923086ec23538f5e` | Retrying a saved note returns the existing result with HTTP 200. |
