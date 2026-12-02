# 10: Assert Home navigation and Thread behavior

**Status:** resolved

`client/app.tsx` has 213 survivors, `topic-thread.tsx` has 76, and `topic-edit-form.tsx` has 41. Start with `LinkedScreen` (`53d1f4e742423476`), `LibraryScreen` (`7aa53d62381c1d99`), and `TaskActions` (`550cd550bb263ba2`).

At the existing DOM/Vitest seam, verify linked report navigation, library archive and restore controls, and task and edit outcomes through visible content and actions. Prioritize changed user-visible behavior over markup-only mutants.

- [x] Add focused assertions at the existing Vitest seams and demonstrate that they fail for representative behavior-changing mutants.
- [x] Record focused before/after status counts and remaining tested gaps for the selected files. Preserve the existing project-wide mutation scope and both gates.

[Verification findings](08-verify-integrated-cleanup-gates.md)

## Evidence

The App tests in `src/client/capture-topic.test.ts` exercise the existing jsdom, Fastify, and in-memory SQLite seam with FakePaseo. They verify the Library after archiving and restoring a Topic, the available task actions before and after completion, report links and review destinations from Home and the Thread, and an unconfirmed Takeaway save retried after the server already persisted it. The report test verifies the rendered anchors in their respective sections and simulates browser location changes because jsdom does not follow native links. In an isolated worktree copy, representative source substitutions produced the expected assertion failures and the restored source passed.

### Scoped mutation check

The full reference report is `.fallow/mutation/cleanup-final.json` in the original checkout at `fbb867a`. In that report, `app.tsx` had 163 killed, 213 survived, and 131 with no coverage. `topic-thread.tsx` had 89 killed, 76 survived, and 54 with no coverage. `topic-edit-form.tsx` had 29 killed, 41 survived, and 14 with no coverage.

The before run used `bf129db`. The after run added only the client test changes. Both used Fallow 3.48.0, Vitest 5.1.1, and Node 24.22.3. The same 197 mutant IDs were selected via a local unified diff, with added-line ranges in the table below. The diff scopes the check without applying a source change. Both runs completed with no pending, sampled-out, timed-out, flaky, or runtime-error mutants and no baseline failures or runner errors.

| Source under `src/client/` | Selected lines | Killed before → after | Survived before → after | No coverage before → after |
| --- | --- | ---: | ---: | ---: |
| `app.tsx` | 82–123, 510–515 | 30 → 44 | 37 → 24 | 6 → 5 |
| `topic-thread.tsx` | 56–65, 98–125 | 19 → 49 | 19 → 13 | 26 → 2 |
| `topic-edit-form.tsx` | 22–25, 29–53, 62–90 | 20 → 47 | 26 → 12 | 14 → 1 |
| **Total** | **197 mutants** | **69 → 140** | **82 → 49** | **46 → 8** |

With zero unsuccessful runner outcomes, confirmed kills rose from **45.70%** (69/151) to **74.07%** (140/189). Mutant coverage rose from **76.65%** to **95.94%**. 42 previously surviving mutants and 29 previously uncovered mutants were killed. The before and after runs took 139.2 s and 126.0 s respectively, with zero cache hits. The local report paths are in the commands below.

```powershell
fallow mutation --diff-file .fallow/ticket10-scope.diff --config .fallow-mutation.json --runner-config vitest.config.ts --concurrency 4 --time-budget 6m --format json --output-file .fallow/ticket10-focused-before.json
fallow mutation --diff-file .fallow/ticket10-scope.diff --config .fallow-mutation.json --runner-config vitest.config.ts --concurrency 4 --time-budget 6m --format json --output-file .fallow/ticket10-final-after.json --allow-dirty
```

| Representative ID | Outcome | Observable regression |
| --- | --- | --- |
| `53d1f4e742423476` | Survived → killed | An unrecognized nested URL opens an existing Topic. |
| `3ac61f44b40ec43d` | Survived → killed | A report opened from Home requires the Thread-only URL suffix. |
| `7aa53d62381c1d99` | Survived → killed | The Library shows an error after successfully loading Archived Topics. |
| `439959d54a376bd8` | Survived → killed | A completed task still offers Mark done. |
| `b407150aaed7ee9a` | Survived → killed | Retrying an unconfirmed Takeaway save adds it twice. |
| `c8cca5f16ed709ec` | No coverage → killed | The Thread report link opens with a Home return destination. |

Remaining tested gaps include the ticket-draft task action guard (`550cd550bb263ba2`), the initial Library loading state (`8ee322e8fd850006`), unmatched report suffixes (`7994c6dc0b4c7701`), and task completion feedback while the request is pending (`fe8562e5da0233fd`). The broader source files contain additional mutants outside the selected ranges.

### Build, Vitest, and measured Health

The build passed. The focused DOM tests passed all 16 cases. The full Vitest suite passed all 201 tests across 24 files and measured 84.33% line coverage and 77.30% branch coverage. Fallow Health exited 0 with zero findings, using Istanbul coverage matched to 719 functions and all 59 input files and the existing 20 cyclomatic, 15 cognitive, 30 CRAP, and 60 line thresholds.

```powershell
npm run build
node_modules/.bin/vitest.cmd run src/client/capture-topic.test.ts src/client/ai-reports.test.ts
npm test -- --coverage '--coverage.include=src/**/*.{ts,tsx}' --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/ticket10-final-coverage
fallow health --coverage .fallow/ticket10-final-coverage/coverage-final.json --format json --output-file .fallow/ticket10-final-health.json
```

Production code, runner configuration, project-wide mutation selection, scoring, and Health thresholds are unchanged. The project-wide mutation gate remains tracked in 08.
