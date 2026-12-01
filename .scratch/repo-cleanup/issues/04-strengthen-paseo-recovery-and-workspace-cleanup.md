# 04: Strengthen Paseo recovery and workspace cleanup

**What to build:** Keep run recovery reliable after disconnects and ensure permanent Topic deletion archives only eligible Paseo workspaces.

**Blocked by:** 01 Establish the cleanup baseline.

**Status:** ready-for-agent

- [ ] Address Health findings and meaningful survivors in timeline replay, reconnect reconciliation, and workspace archival and retry.
- [ ] Use the real Home adapter with a fake SDK client for host, workspace, and timeline guarantees. Verify Home’s recovery and retry behavior through the existing API seams.
- [ ] Record the scoped Health and targeted mutation results, including the remaining survivors and uncovered mutants relevant to these behaviors.

[Source spec](../spec.md)
