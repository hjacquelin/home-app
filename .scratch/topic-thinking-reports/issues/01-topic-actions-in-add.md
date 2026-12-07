# 01: Move the three Topic actions into + Add

Status: resolved

Blocked by: None (can start immediately)

**What to build:** Launch Topic work from the floating + Add menu alongside its existing choices.

- [x] The menu contains Think it through with AI, Start an Initiative, and Explore with Wayfinder on eligible Topics, including Topics with zero Captures. Remove the previous standalone launch buttons.
- [x] Thinking opens the context picker. Only explicitly starting the run launches Paseo and creates a run.
- [x] Initiative creation retains its origin link, Wayfinder retains its exploration flow, and Archived Topics retain their launch restrictions.
- [x] Exercise the three menu actions and archive restrictions through the existing Playwright scenarios with the Paseo fixture.

## Answer

Verified the three + Add actions on eligible and zero-Capture Topics, the context picker where only an explicit start launches Paseo, Archived launch restrictions, and the Initiative origin link and Wayfinder flow in the thinking, initiative, and personal-workflow browser specs with the Paseo fixture. Verified on integration commit `8d47dc4` (merged via `8986eef`); re-verified on `7f75e94`.
