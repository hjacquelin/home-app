# 03: Install Home and save a Capture on Wi-Fi

**What to build:** Use the physical Pixel on home Wi-Fi with Tailscale off to install Home, save a Capture, and enable reminders.

**Blocked by:** 02: Configure firewall, DNS, and trusted HTTPS

**Status:** resolved

- [x] Install the private CA’s public root certificate on the Pixel and open https://app.home in Chrome on home Wi-Fi with Tailscale off. Verify that Chrome shows no certificate warning.
- [x] Install Home from Chrome and launch it from its icon. Verify that it opens a blank Capture.
- [x] Save a disposable test fragment and enable reminders. Keep the Capture and subscription for the cellular check.
- [x] Record the physical Pixel results separately from desktop or emulator results.

## Comments

Physical Pixel acceptance, reported by the operator. The installed app ran at `https://app.home` with the private CA trusted, and the operator confirmed the Wi-Fi Capture checks in the runbook.
