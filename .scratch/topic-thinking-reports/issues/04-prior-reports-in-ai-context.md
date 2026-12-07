# 04: Include completed reports in later AI thinking runs

Status: resolved

Blocked by: None (can start immediately)

**What to build:** Let later thinking runs build on the reports in their selected Topics.

- [x] Include completed report text from the launching Topic and any additional Topics the user selects. Exclude reports from Topics outside that selection.
- [x] Identify the reports as prior AI output and convey the current approval state of each proposal. Pending and failed runs supply no completed report.
- [x] Use the existing Playwright and Paseo fixture to inspect the context delivered on subsequent launches before and after approval, including a report from an additional selected Topic.

## Answer

Verified prior-report context in the thinking server suite (launching and selected Topics included with owner and approval state, unselected Topics excluded, failed runs supply no report, state flips after approval) and in the browser spec inspecting the delivered context before and after approval with an additional selected Topic, using the Paseo fixture. Verified on integration commit `211276e`; re-verified on `7f75e94`.
