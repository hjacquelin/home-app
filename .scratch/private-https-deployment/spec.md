# Private HTTPS deployment for Home

Status: resolved

## Problem Statement

I want to use Home from my Pixel on home Wi-Fi with Tailscale switched off and from outside my home with Tailscale on. Home listens on the Windows PC's loopback address today, so the existing reverse proxy on my Proxmox mini PC cannot forward requests to it. I already have local DNS, Nginx Proxy Manager, and a Tailscale subnet router. I need a certificate the Pixel trusts and a way for the proxy to reach Home.

## Solution

Use one URL, `https://app.home`, for the installed Pixel app. At home, the Wi-Fi DNS resolves the name to Nginx Proxy Manager. Away, the existing Tailscale DNS and subnet route reach the same proxy. Nginx Proxy Manager serves a certificate issued by a private CA and forwards requests to Home on Windows. One HTTPS origin keeps the installed app and its reminder subscription usable across both paths.

## User Stories

1. As the person using Home, I want to open it on home Wi-Fi with Tailscale off, so that I can capture a thought without connecting a VPN first.
2. As the person using Home away from home, I want to open the same URL over Tailscale, so that the same installed app works on cellular.
3. As the person installing Home, I want Chrome to trust the connection on both networks, so that I can install Home and use its browser features.
4. As the person capturing a thought, I want to save on Wi-Fi and reopen the Capture over Tailscale, so that I can continue with the same Thread after leaving home.
5. As the person using reminders, I want the same subscription to work across both networks, so that tapping a reminder opens the Home app I already installed.
6. As the person operating Home, I want to use my existing local hostname and DNS, so that I can set it up without acquiring a public domain.
7. As the person operating the proxy, I want to issue a certificate for `app.home` and import it into Nginx Proxy Manager, so that the proxy can handle HTTPS.
8. As the person managing certificate trust, I want to install the CA's public root certificate on the Pixel once, so that it trusts future certificates issued by that CA for Home.
9. As the person maintaining Home, I want to renew the server certificate manually using the same CA, so that I can replace it without reinstalling the root on my Pixel.
10. As the person running Home on Windows, I want to configure the listening address, so that the proxy can forward to Home over the LAN.
11. As the person running Home locally, I want the default startup to keep listening on loopback, so that a local test works without setting up the proxy.
12. As the person protecting access to Home, I want the Windows firewall to allow only the proxy to connect to Home's backend port, so that LAN clients reach the service through the intended HTTPS entry point.
13. As the person using Home for myself, I want to rely on the existing LAN and tailnet controls, so that I can open Home without a separate sign-in.

## Implementation Decisions

- Keep Home, its SQLite database, and its local Paseo connection on the Windows PC. Keep serving the web app and API from a single Fastify service.
- Make the listening address configurable at startup. Preserve loopback as the default and keep the existing port setting. For this deployment, use the Windows PC's LAN address and port 3030.
- Scope Windows Firewall access to the reverse proxy as seen by Windows. Only that proxy should be able to reach the backend port over the network.
- Add an `app.home` record in the existing local DNS if needed. Use the same hostname from Wi-Fi and from the Pixel on Tailscale. Reuse the configured subnet routing and DNS resolution.
- Terminate TLS in Nginx Proxy Manager on the Proxmox mini PC. Configure the `app.home` proxy host to forward the web app and API to the Windows listener over HTTP.
- Issue a server certificate with `app.home` in its Subject Alternative Name. Import the server certificate and its matching private key into Nginx Proxy Manager. Install the public root certificate on the Pixel and keep the CA signing key on the issuing machine.
- Record the server certificate expiry and replace the certificate manually before it expires. Issue the replacement from the same CA.
- Use existing LAN and tailnet access controls. This single-user deployment has no separate sign-in. Anyone with access to the proxy host can use Home with the same app capabilities.
- Document startup configuration, proxy and certificate setup, Pixel trust, manual renewal, and the two-network acceptance check.

## Testing Decisions

- Verify observable behavior through the application startup command and the existing browser Capture journey. Use a disposable SQLite database. Check that Home answers on loopback by default and on the configured address when supplied. Exercise save and reopen through the normal browser entry point.
- On the physical Pixel, turn Tailscale off while connected to home Wi-Fi. Open `https://app.home` without a certificate warning, install Home from Chrome, open a blank Capture from its icon, save a test fragment, and enable reminders.
- Switch the same Pixel to cellular with Tailscale on. Reopen the same installed app without a certificate warning and find the test Capture in Library with its original wording. Verify the existing reminder subscription by delivering a test reminder after the switch and tapping through to Home. Use the existing reminder test procedure with disposable data.
- Verify that Nginx Proxy Manager can reach Windows port 3030 and that a different LAN device cannot reach that port directly. Confirm that the Pixel can still reach the app through the proxy. Record the physical checks separately from emulator or desktop results.

## Out of Scope

- Public internet exposure, public domain registration, and public DNS certificate validation.
- Moving the Home service, its data, or Paseo onto Proxmox.
- Replacing the existing DNS, reverse proxy, or Tailscale routing setup.
- Automated certificate renewal, Home sign-in, and changes to Capture, AI, or reminder behavior.

## Further Notes

[ADR 0001](../../docs/adr/0001-serve-home-at-one-private-https-origin.md) records this deployment decision and supersedes the Tailscale Serve deployment choice in the [personal workflow spec](../personal-workflow/spec.md).
