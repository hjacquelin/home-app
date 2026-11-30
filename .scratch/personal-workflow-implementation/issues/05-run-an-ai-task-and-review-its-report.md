# 05: Run an AI task and review its report

**What to build:** Start AI work deliberately, continue it in Paseo, and review its result in Home.

**Blocked by:** 03 Own and close tasks in a Thread

**Status:** resolved

- [ ] Only an explicit Run with AI action starts a run for an AI-owned task. Pass the current Topic and selected task. Use the configurable Home repo/project and local Paseo endpoint by default, create one workspace per Topic on first AI use, and reuse it for separate sessions via the Paseo TypeScript SDK.
- [ ] Persist the run and its source before launch and record the host, workspace, and agent IDs. Verify native Paseo and browser links open the same session on Pixel through the existing pairing. Keep the task open while input or permission is pending.
- [ ] Accept a validated live final report only for the current run and expected agent with evidence of successful completion. Save it, complete the task, and enqueue the review in one idempotent SQLite transaction. Test duplicate events and invalid reports with a fake Paseo adapter.
- [ ] Show pending reports first on Home, hiding the section when empty, and show the pending link in the Topic's resume summary and the report at its completion point in the timeline. Opening a report leaves it pending.
- [ ] Marking a report reviewed removes it from the queue and pending links, preserves the summary, reviewed report, and session in the Thread, and returns to the originating Home or Topic view. Verify both routes with Playwright.

[Source spec](../../personal-workflow/spec.md)

## Comments

### Integration verification

Live Windows report and both Chrome review routes passed. Paired Pixel links pending.

The user confirmed the browser link opens the correct session on Windows. Home's native URL passed the installed Paseo protocol parser, and Windows had no `paseo:` handler registered for the desktop user's account. Desktop protocol registration is separate from the Pixel acceptance check. The user will verify both links on the Pixel after the private HTTPS deployment spec is implemented.

The user registered `paseo:` for their Windows account and confirmed that **Open in Paseo** works on desktop. The paired Pixel check is still pending.

### Pixel acceptance

The user confirmed that both Paseo links open the same session on the paired Pixel. The live permission and cancellation recovery scenarios remain tracked in ticket 06.
