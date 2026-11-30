# 04: Reopen the Capture and verify reminders on cellular

**What to build:** Continue using the same installed Home app, Capture, and reminder subscription on the physical Pixel after switching to cellular with Tailscale on.

**Blocked by:** 03: Install Home and save a Capture on Wi-Fi

**Status:** resolved

- [x] On the same Pixel, switch to cellular with Tailscale on. Verify that the installed app reaches https://app.home through the existing DNS and subnet route without a certificate warning.
- [x] Find the test Capture in Library and reopen its Thread. Verify that the fragment retains its original wording.
- [x] Use the existing reminder test procedure with disposable data to deliver a test reminder to the existing subscription after the switch. Tap it and verify that it opens the installed Home app.
- [x] Document the [two-network acceptance check](../../../docs/private-https-deployment.md#physical-pixel-acceptance).
- [x] Record the physical Pixel results separately from desktop or emulator results.

## Comments

Physical Pixel acceptance, reported by the operator. The operator confirmed the cellular Capture and reminder checks using the disposable database and the runbook. Exactly one notification arrived, with no duplicates after two service restarts.
