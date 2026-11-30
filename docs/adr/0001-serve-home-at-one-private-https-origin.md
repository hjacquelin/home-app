# Serve Home at one private HTTPS origin

Use `https://app.home` on the Pixel both on home Wi-Fi with Tailscale off and away through the existing Tailscale subnet router. Both paths use the existing local DNS and Nginx Proxy Manager on the Proxmox mini PC. A single origin lets the installed app and notification subscription work on both networks. This supersedes the original spec's Tailscale Serve deployment choice.

Nginx Proxy Manager terminates TLS with a certificate for `app.home` issued by a private CA. Install the public root certificate on the Pixel and renew the server certificate manually using the same CA. The issuing machine retains the CA signing key.

Home runs on the Windows PC and accepts HTTP on its LAN address on port `3030`. Windows Firewall permits that port from the reverse proxy only. The experiment uses existing LAN and tailnet access controls. Anyone who can reach the proxy host and use the app can read and change Home data and start AI runs.
