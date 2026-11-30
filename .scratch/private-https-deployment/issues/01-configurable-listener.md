# 01: Add and test Home’s configurable listener

**What to build:** Let Home on Windows use a configured listening address while preserving loopback for local startup and retaining the existing port setting.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] Start Home through its normal startup command with a disposable SQLite database and verify that it answers on loopback by default.
- [x] Start Home with an explicit listening address and port and verify that it answers there.
- [x] Save and reopen a Capture through the normal browser entry point using the configured listener.
- [x] Document how to start Home on the Windows LAN address and port 3030 for the proxy deployment.

## Comments

Implemented on `private-https-deployment-integration`. With disposable databases, `npm start` served the Capture page on the default IPv4 loopback address and on an explicit IPv4 loopback address and port. Playwright in desktop Chrome used the same startup entry point to check that an unset or empty `HOME_HOST` binds to `127.0.0.1` only, and that an explicit IPv6 address and port support Capture save and reopen. The [deployment runbook](../../../docs/private-https-deployment.md) covers Windows LAN setup. Live LAN and physical Pixel checks are tracked in tickets 02–05.
