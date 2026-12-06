# 04: Include completed reports in later AI thinking runs

Status: ready-for-agent

Blocked by: None (can start immediately)

**What to build:** Let later thinking runs build on the reports in their selected Topics.

- [ ] Include completed report text from the launching Topic and any additional Topics the user selects. Exclude reports from Topics outside that selection.
- [ ] Identify the reports as prior AI output and convey the current approval state of each proposal. Pending and failed runs supply no completed report.
- [ ] Use the existing Playwright and Paseo fixture to inspect the context delivered on subsequent launches before and after approval, including a report from an additional selected Topic.
