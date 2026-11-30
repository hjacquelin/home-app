# 02: Configure firewall, DNS, and trusted HTTPS

**What to build:** Make Home available on home Wi-Fi at https://app.home through the existing Nginx Proxy Manager and local DNS. An agent prepares the runbook. The operator uses local administrative access and fills in the deployment-specific addresses.

**Blocked by:** 01: Add and test Home’s configurable listener

**Status:** resolved

- [x] Provide a runbook for the Windows listener, firewall scope, local DNS, proxy host, private CA and Pixel trust setup. See the [deployment runbook](../../../docs/private-https-deployment.md).
- [x] Run Home on the Windows LAN address at port 3030. Verify that the Windows firewall permits backend access from the proxy address as seen by Windows and that a different LAN device cannot connect directly.
- [x] Resolve app.home to Nginx Proxy Manager using the existing local DNS. Verify that the proxy forwards both the web app and API to Home over HTTP.
- [x] Issue a server certificate with app.home in its Subject Alternative Name and import it and its matching key into Nginx Proxy Manager. Keep the CA signing key on the issuing machine.
- [x] Verify HTTPS through the proxy from home Wi-Fi with a client that trusts the CA. Use the existing LAN and tailnet access controls.

## Comments

The operator confirmed the live deployment checks in the runbook. After restoring AdGuard DNS resolution, curl reached Home through `https://app.home` and returned the expected app response.
