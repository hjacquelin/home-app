# 10: Approve and publish implementation tickets in Paseo

**What to build:** Draft from the approved Spec, review the breakdown in Paseo, and publish approved work to the Initiative's tracker.

**Blocked by:** 06 Recover AI work after a disconnect, 09 Start a linked Initiative and approve its Spec

**Status:** resolved

- [x] Require a linked approved Spec and an explicit Run with AI action to invoke the to-tickets skill with the approved Spec reference. Apply the same gate to software and real-world Initiatives.
- [x] Use the corresponding Paseo project and tracker for a dedicated repo, defaulting to Home. Complete interactive tracker setup if the chosen repo needs it.
- [x] Require the user's approval in Paseo before publication. Keep implementation tickets separate from Wayfinder decision tickets and link the resulting tickets, session, and report in the Initiative Thread.
- [x] Use a test tracker to verify that only approved work is published and that the report and tracker references can be recovered after reopening Home.

[Source spec](../../personal-workflow/spec.md)

[Architecture decision for isolated Paseo ticket drafting](../../../docs/adr/0003-isolate-paseo-ticket-drafting.md)

## Comments

### Integration verification

Isolated test adapter passed. Production drafting remains blocked because read-only Codex settings retain delegated MCP and plugin tools. The isolated daemon probe established connectivity only.

### Approval workflow decision

The user confirmed that Paseo is the working environment for reviewing, revising, and approving the exact ticket proposal. Home starts the run from the approved Spec, publishes the approved proposal to the Initiative's tracker, and records links to the tickets, report, and session. The current test flow's approval button in Home is interim. The finished flow requires a single approval in Paseo.

### Implementation and remaining live verification

Home now accepts an exact-revision approval submitted as a Paseo user message and removed the Home-side approval endpoint and button. A stored approval can be retried after Home restarts. Integration coverage verifies draft-host routing for a dedicated repository, rejection of stale and assistant-only approvals, exact publication after one approval, and report and ticket links after reopening. The automated browser workflow also verifies the links after a SQLite backup and restore.

Live acceptance remains open. The Windows Home host has no registered isolated Paseo destination and no Docker or WSL runtime available to this session. Configure a separate host with a verified tracker write boundary, connect Home and the Paseo client, and run a disposable tracker check through drafting, revision, approval, and session resume. The regular daemon remains disabled for ticket drafting.

### WSL draft-host setup

The user installed Ubuntu 26.04 on WSL 2. A password-protected Paseo 0.17.4 container with Codex CLI 0.172.0 now answers on Windows loopback port 6768. It has a read-only disposable Spec checkout and no Windows checkout or Docker socket mount. The draft bridge rejects new connections to the WSL host and private networks. A local Codex sandbox probe confirmed that shell commands can run but cannot write the daemon state or connect to the daemon socket. Windows Home can authenticate to the isolated daemon, and a disposable Home instance is prepared on port 3031. Codex device sign-in and live approval and publication remain pending.

After the user signed in, Codex loaded the to-tickets skill and drafted two tickets through Home on the disposable tracker. Paseo prefixed its final JSON with a Markdown divider. A regression test reproduced Home rejecting this format, and the parser now accepts the divider. The same Paseo session resumed after a daemon restart and returned the revised proposal. Home stored both tickets and matched the advertised approval command to the exact revision. The tracker stayed empty through both drafts. Waiting for the user to submit the revised approval in Paseo before checking publication.

The user submitted the revised approval directly in Paseo. Home published the two approved Markdown files byte for byte in one implementation folder. After a Home restart, the Initiative still showed one report, one pending review item, two working ticket links, and the isolated Paseo session route. This live acceptance used the disposable tracker and database. The regular Home instance has not been configured to route drafting through this host.

### Regular Home acceptance

The user subsequently confirmed that ticket drafting worked in their regular Home instance with the isolated WSL Paseo host.

### Final review

Home now recovers approvals completed while it was disconnected when the saved Paseo timeline contains completed-turn evidence. The regression test verifies publication after restart and a single review item. A read-only check recovered the approval from the live disposable Paseo transcript without pre-recorded turn IDs. The final build, 56 Vitest tests, and 20 Playwright tests passed.
