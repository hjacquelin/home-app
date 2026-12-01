# 03: Verify workspace archival

**What to build:** Verify that Home archives only the intended Paseo workspace after permanent Topic deletion and can retry when Paseo has yet to confirm archival.

**Blocked by:** None (can start immediately).

**Status:** resolved

- [x] Exercise the real Home adapter in Vitest with a fake Paseo SDK client.
- [x] Verify that a host mismatch prevents archival, including a mismatch detected after listing workspaces.
- [x] Verify that Home finds the exact workspace across result pages without archiving a workspace that only shares its ID prefix.
- [x] Verify that an in-progress archive, a Paseo error, or a response without confirmation leaves cleanup eligible for retry, and that confirmed archival or an already absent workspace completes the operation.

After all three tickets land, run Fallow mutation testing against the Paseo SDK adapter and record the surviving and uncovered mutants.

## Comments

Vitest verified both host checks, exact workspace matching across pages, retryable responses, and confirmed or already completed archival.

The targeted Fallow run completed on all 329 adapter mutants. It reported 136 killed, 69 survived, 2 timed out, and 122 uncovered. Mutant coverage rose from 0% to 62.92%, with a 66.67% mutation score. Reconciliation (31 survivors) and launch (17) had the most survivors. The largest uncovered groups were timeline subscription (29) and ordinary task and Thinking prompts (20 and 19). The local report is at .fallow/mutation/paseo-sdk-report.json.
