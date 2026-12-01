# 07: Simplify usage review and reminders

**What to build:** Keep usage review’s explicit context sharing and follow-up task selection intact, and keep reminders timely and free of duplicates.

**Blocked by:** 01 Establish the cleanup baseline.

**Status:** resolved

- [x] Address Health findings and meaningful survivors in usage review and reminder behavior.
- [x] Verify context selection and preview, follow-up task selection, and reminder timing and deduplication with existing Vitest seams. Run affected Playwright scenarios.
- [x] Record scoped Health and targeted mutation results for each flow.

[Source spec](../spec.md)

## Verification

Implementation commit `0e4ae2c`. Node v24.22.3, Vitest and its V8 provider 5.1.1, and Fallow 3.48.0. The V8 provider was installed locally for verification.

- Vitest passed 139 tests in 18 files, including 66 focused tests for usage review, reminders, Web Push, and reminder API requests.
- The build and both affected Playwright scenarios passed in Chrome. Usage review covers selecting Captures, invalidating a preview when the selection changes, sending the displayed material, and creating a selected task. Reminder controls cover permission denial, opt-in and opt-out with the push service stubbed at the browser boundary.
- Fallow Health matched measured Istanbul coverage in all 58 files in the coverage input. All 14 ticket 07 findings are cleared. The full report has 44 findings elsewhere and exits 1 with the existing thresholds. The Vitest report records 60.95% statements, 54.42% branches, and 64.37% lines. Web Push exercised 33/34 branches, the review validator 28/28, and the reminder scheduler and routes 29/31. Vitest's configured scope leaves the two React modules to the Playwright scenarios.

```powershell
npm test -- --coverage --coverage.include='src/**/*.{ts,tsx}' --coverage.reporter=json --coverage.reporter=text-summary --coverage.reportsDirectory=.fallow/ticket-07-coverage
npx --no-install fallow health --coverage .fallow/ticket-07-coverage/coverage-final.json --format json --output-file .fallow/ticket-07-health.json
npm run test:e2e -- e2e/usage-review.spec.ts e2e/reminders.spec.ts
```

### Targeted mutation

```powershell
npx --no-install fallow mutation src/server/reminders.ts src/server/reminder-store.ts src/server/web-push.ts src/server/usage-review.ts src/server/usage-review-store.ts src/domain/usage-review.ts src/client/usage-review.tsx src/client/reminder-settings.tsx src/client/api.ts --config .fallow-mutation.json --concurrency 6 --format json --output-file .fallow/ticket-07-mutation.json
```

The run completed in 19m 35s with 16 cache hits, zero pending mutants, zero baseline failures, and zero runner errors. The full targeted report has 1,058 mutants, including the other functions in the shared API client file. Its confirmed kill rate is **80.91%** (407 / 503) and its reported mutant coverage is **52.23%**. The project-wide coverage floor is evaluated in ticket 08.

| Ticket scope | Killed | Survived | Timeout | Flaky | No coverage | Pruned |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Usage review server and store | 214 | 61 | 7 | 0 | 23 | 0 |
| Usage review result validator | 80 | 3 | 0 | 0 | 0 | 0 |
| Usage review screens | 0 | 0 | 0 | 0 | 228 | 0 |
| Reminder server and store | 95 | 11 | 5 | 1 | 3 | 0 |
| Web Push | 18 | 7 | 0 | 0 | 0 | 60 |
| Reminder controls | 0 | 0 | 0 | 0 | 90 | 0 |
| Reminder subscription API client | 0 | 0 | 0 | 0 | 0 | 7 |

Verified 51 baseline survivors now killed by matching the original mutant IDs. The reminder scheduler kills include both prioritized mutants (`901dbee9eddefec0` and `250f446b18d32a32`) through an inactivity test that expects no premature dispatch or spurious failure warning. The retry test kills `d78b9c87ec4e87b1` by checking the five-minute minimum. Usage review kills include `d3e225b7bc1324ca` through invalid preview selections and `9f3589d10c395cff` through task availability after archiving a Topic. The Web Push tests exercise definite connection failure, uncertain delivery, and HTTP response classification. The client API test verifies PUT, DELETE, and server-error handling around the calls pruned by Fallow's side-effect rules.
