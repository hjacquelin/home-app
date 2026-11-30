# 11: Get one Pixel reminder after seven days away

**What to build:** Opt in to a phone reminder that opens Home after a week of inactivity.

**Blocked by:** 01 Save and reopen a Capture on Pixel

**Status:** resolved

- [ ] Register the installed Pixel Chrome PWA through Enable reminders, store its subscription in SQLite, and keep the VAPID private key on the PC. Opt-out removes the subscription.
- [ ] Measure seven elapsed days from the latest Capture save or deliberate Topic revisit. Check on startup and periodically, recheck eligibility before sending, and persist a claim in SQLite to prevent duplicate sends across restarts and overlapping checks. A new save or revisit starts a fresh inactivity period.
- [ ] Retry definite transient rejections, suppress retries when acceptance is uncertain, use a short expiry for queued pushes, and remove permanently rejected subscriptions.
- [ ] Use a controlled clock and fake push sender to verify opt-in, threshold, startup catch-up, duplicate suppression, and a new inactivity period. On Pixel, receive a generic push with the app closed and phone locked, then tap it to open or focus Home on the tailnet. Push payloads contain no Capture or Thread content.

[Source spec](../../personal-workflow/spec.md)

## Comments

### Integration verification

Controlled-clock, fake push, and desktop checks passed. Locked Pixel delivery and tap-through pending.

The user will run the physical Pixel checks after the private HTTPS deployment spec is implemented.

### Pixel acceptance

The user confirmed the lock-screen reminder test. Private HTTPS deployment ticket 04 records cellular tap-through to Home and exactly one notification with no duplicates after two service restarts.
