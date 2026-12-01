# Repo cleanup and test effectiveness

Status: ready-for-agent

## Problem Statement

Home's build and tests pass, but Fallow Health still flags complex code. The last run with measured Vitest coverage reported 61 findings above threshold. The last project-wide mutation run reported a 70.26% built-in score and 56.02% mutant coverage. It counted 277 timeouts as detections. Those results predate the new Paseo SDK adapter tests, so they provide historical context for the cleanup.

## Solution

Clean up Home in independently verifiable slices while preserving its existing behavior. Finish with Fallow Health exiting successfully using fresh Vitest coverage and at least 80% of tested mutants killed by test failures under the current project-wide Vitest scope.

## User Stories

1. As a maintainer, I want a fresh baseline that includes the Paseo SDK adapter tests, so that I can measure cleanup against the current repository.
2. As a maintainer, I want Fallow Health to exit with code 0 using measured coverage, so that I can verify the cleanup against the existing thresholds.
3. As a Home user, I want to keep capturing thoughts and reopening Topics, so that cleanup preserves my existing workflow.
4. As a Home user, I want Topic archival, restoration, and eligible permanent deletion to behave as before, so that I can still manage saved work safely.
5. As a Home user, I want Paseo run recovery and isolated ticket drafting to keep working, so that refactors preserve the guarantees I rely on.
6. As a maintainer, I want tests to catch meaningful changes in behavior, so that a higher mutation kill rate reflects stronger regression protection.
7. As a maintainer, I want timeouts, flaky results, and runner errors to count against the kill-rate target, so that the result reflects confirmed test failures.
8. As a maintainer, I want mutant coverage to stay at or above the fresh baseline, so that the kill rate improves without reducing the share of eligible code the tests exercise.
9. As a maintainer, I want a complete project-wide mutation report, so that I can verify the final result and see the remaining gaps.
10. As a maintainer, I want cleanup tickets that can be verified one at a time, so that I can review behavior-preserving changes in manageable slices.

## Implementation Decisions

- Start with a fresh baseline on the current code, including the Paseo SDK adapter tests. Record the Fallow version, commands, Health findings, mutation status counts, and mutant coverage.
- Resolve Health findings through behavior-preserving refactoring, verified dead-code removal, or stronger tests where measured coverage affects the finding. Keep the existing Health thresholds, severities, and analysis scope.
- Run mutation testing project-wide with the existing Vitest runner and mutation configuration. Keep the current mutation selection and exclusions. Add or strengthen tests within the existing Vitest scope where they detect meaningful survivors.
- Preserve the behavior of Home's API, UI, persisted records, and Paseo workflows. Preserve the decisions in the existing ADRs, including verified draft-host isolation and archival of only eligible Paseo workspaces.

## Testing Decisions

- Test observable behavior at existing seams. Prefer Fastify API integration tests with isolated SQLite and a fake Paseo adapter for Home workflows. Use the real Home adapter with a fake SDK client for host identity, timeline, and archival behavior. Use existing Playwright scenarios to verify affected browser flows.
- Prefer assertions that fail when a user-visible result or required boundary guarantee changes. Use surviving mutants to identify missing scenarios. Keep assertions independent of private helpers, incidental call ordering, or exact prompt wording.
- Use focused tests and targeted mutation runs during implementation. Run the existing Vitest suite and build for final verification, and run the existing Playwright suite to check browser behavior.
- Generate fresh Vitest coverage for the final revision. Run `fallow health` with that coverage report and the existing thresholds. The exit code must be `0`.
- Finish with a complete project-wide mutation run with no pending mutants or baseline failures. Compute the confirmed kill rate as `killed / (killed + survived + timeout + flaky + runtime_error)`. The result must be at least 80%, and reported mutant coverage must be at least the fresh baseline. Record the raw counts and coverage alongside the result.

## Out of Scope

- New product features, UX redesigns, or changes to deployment and data contracts.
- Adding Playwright to the mutation runner or setting a new project-wide line or branch coverage target.
- Passing either gate by suppressing findings, relaxing thresholds, or narrowing the existing analysis scope.

## Further Notes

Fallow's built-in mutation score credits timeouts as detections. The acceptance calculation above uses the report's status counts to measure confirmed kills. [Fallow mutation scoring](https://fallow.tools/docs/cli/mutation/#statuses)

The previous end-to-end project-wide mutation run took about 3 hours 46 minutes. Use the baseline to split implementation tickets by behavior or module, then verify both gates on the integrated revision.
