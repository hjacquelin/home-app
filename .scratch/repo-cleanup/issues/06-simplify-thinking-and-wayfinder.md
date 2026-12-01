# 06: Simplify Thinking and Wayfinder workflows

**What to build:** Keep the user in control of Thinking proposals and let them reopen the right Wayfinder exploration from its source Capture.

**Blocked by:** 01 Establish the cleanup baseline.

**Status:** resolved

- [x] Address Health findings in the Thinking and Wayfinder workflows while preserving proposal approval and Capture-to-map association.
- [x] Target meaningful survivors using tests that check approval behavior and correct map or ticket reopening. Verify the two flows independently with existing test seams.
- [x] Record scoped Health and targeted mutation results for each flow.

[Source spec](../spec.md)

## Verification

Measured implementation revision `4940312`, which includes integration tip `c8d7d7b`. Tool versions were Node 24.22.3, Vitest and its V8 provider 5.1.1, and Fallow 3.48.0. Chrome ran the Playwright suite.

- Vitest passed 175 tests in 21 files, including 12 Thinking and Wayfinder API and UI tests. The build and all 25 Playwright tests passed.
- Thinking still requires an explicit approval or decline. The tests cover Topic ownership, replay, invalid proposals, context selection, and a failed launch retried with the same request ID.
- Wayfinder reopens the map, Spec, and numbered child tied to its source Capture. The tests distinguish same-title maps in different directories and cover relinking, a missing map label, and Windows path separators.
- Fresh V8 coverage matched 708 functions and all 58 files in Fallow. Thinking went from 4 Health findings to 0 and Wayfinder went from 7 to 0. Health exited 1 with 10 findings outside ticket 06. The thresholds and Health analysis scope were unchanged.

| Area | Measured branches covered |
| --- | ---: |
| Thinking controls | 35/50 |
| Thinking validation, server, and store | 131/161 |
| Wayfinder screen and controls | 47/66 |
| Wayfinder server, store, and tracker | 200/257 |

```powershell
npm test -- --coverage --coverage.include='src/**/*.{ts,tsx}' --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/cleanup-06-coverage
npx --no-install fallow health --coverage .fallow/cleanup-06-coverage/coverage-final.json --format json --output-file .fallow/cleanup-06-health.json
npm run test:e2e -- --workers=2
```

### Targeted mutation

Manually replayed four survivors from ticket 01 one at a time. Each produced a focused Vitest assertion failure with the source mutated and passed after restoration.

| Workflow | Mutant | Failed expectation |
| --- | --- | --- |
| Thinking | `4a8a513ba34492ba` | An absent final message leaves the run awaiting a reply. |
| Thinking | `2819ac9b244397e3` | An oversized reply cannot become an actionable proposal. |
| Wayfinder | `5fe53f8a6b425806` | Relinking rejects ordinary tracker notes without the Wayfinder map label. |
| Wayfinder | `9f3fa7f62f2264d0` | Relinking accepts the correct map when the path uses Windows separators. |

Two additional seeded changes also failed their focused tests before restoration. The Thinking store accepted a decision from a different Topic, and the Wayfinder UI linked a child under a different exploration ID.

Fallow’s bounded samples finished with zero baseline failures, runner errors, or worktree changes. Both hit the configured limits and have pending mutants. The confirmed kill rates below apply to the executed samples.

| Workflow | Killed | Survived | No coverage | Pruned | Pending | Confirmed kill rate | Reported mutant coverage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Thinking | 6 | 1 | 67 | 0 | 527 | 85.71% | 88.85% |
| Wayfinder | 2 | 2 | 94 | 67 | 646 | 50.00% | 87.37% |

Both samples recorded zero timeouts, flaky results, and runtime errors. Thinking’s automated kills included both replayed validation mutants. The Wayfinder sample exercised the tracker reader, and its separately replayed mutants exercised map relinking. The project-wide mutation gate belongs to ticket 08.

```powershell
npx --no-install fallow mutation src/client/thinking-controls.tsx src/domain/thinking.ts src/server/thinking.ts src/server/thinking-store.ts --config .fallow-mutation.json --max-mutants 8 --time-budget 120s --concurrency 4 --format json --output-file .fallow/cleanup-06-thinking-final-mutation.json
npx --no-install fallow mutation src/client/wayfinder.tsx src/server/wayfinder.ts src/server/wayfinder-store.ts src/server/wayfinder-tracker.ts --config .fallow-mutation.json --max-mutants 8 --time-budget 120s --concurrency 4 --format json --output-file .fallow/cleanup-06-wayfinder-final-mutation.json
```
