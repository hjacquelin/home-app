# 03: Link an approved proposal to its task or plan

Status: resolved

Blocked by: 02 — Show each AI thinking run in the Thread

**What to build:** Approve a proposal from its report and follow a link to the resulting work.

- [x] Before approval, the proposal appears within the report. Approval creates one separate task or plan in the Thread.
- [x] Keep the full original report in place and replace the approval control with a link to the resulting item. The link still works after reload.
- [x] An AI-owned task runs only when the user explicitly starts it.
- [x] Exercise task and plan approval through Playwright, follow each link, and use the Paseo fixture to verify approval alone launches no run.

## Answer

Verified task and plan approval in the thinking browser spec: the full report stays in its thinking-run entry, the approval control becomes a link to the separate Thread task/plan that still works after reload, and approval alone launches no Paseo run. Client behaviour also covered by the topic-thread tests. Verified on integration commit `fced427`; re-verified on `7f75e94`.
