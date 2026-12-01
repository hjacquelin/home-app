# 02: Enforce ticket drafting isolation

**What to build:** Verify that Home only starts Initiative ticket drafting on the configured isolated Paseo host.

**Blocked by:** None (can start immediately).

**Status:** resolved

- [x] Exercise the real Home adapter in Vitest with a fake Paseo SDK client.
- [x] Verify that a drafting request on the regular host fails before creating a Paseo session.
- [x] Verify that host validation rejects a missing or unexpected isolated host ID.
- [x] Verify that the matching isolated host can start the draft and that Home requests the read-only drafting session options.

## Comments

Vitest verified the regular-host launch rejection, missing and mismatched host identity, and the restricted options sent for an isolated draft session.
