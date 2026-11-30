# 13: Verify the experiment with the personal workflow case

**What to build:** Use the personal workflow effort to test whether Home helps the user resume after time away.

**Blocked by:** 04 Pick up unfinished work from Home, 08 Reopen Wayfinder exploration from its Capture, 10 Approve and publish implementation tickets in Paseo, 11 Get one Pixel reminder after seven days away, 12 Review usage and choose one adjustment

**Status:** wontfix

- [ ] Keep the original Wayfinder exploration and Spec reachable from the source Capture. If the user chooses to start implementation, link its Initiative and use its separate implementation tickets.
- [ ] After time away, use short cues to find the exploration and any implementation work. Record where the user looks first, when they switch Library sections, and whether the links help.
- [ ] Make a consistent backup of the host-local SQLite database and verify a restore preserves the workflow records and their links.

[Source spec](../../personal-workflow/spec.md)

## Comments

### Integration verification

Disposable SQLite restore recovered records and links. Physical Pixel and observations after time away pending.

### Scope decision

Dropped at the user's request. Pixel checks for Capture, Paseo links, and reminders are tracked in their own tickets.
