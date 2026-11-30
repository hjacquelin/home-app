# 05: Document manual certificate renewal and verify it when performed

**What to build:** Let the operator replace the expiring app.home certificate manually while retaining trust on the Pixel. An agent writes the procedure. The operator verifies it when performing a renewal.

**Blocked by:** 02: Configure firewall, DNS, and trusted HTTPS (live verification only)

**Status:** resolved

- [x] Document how to record the active certificate’s expiry and replace the certificate before it expires. See [manual certificate renewal](../../../docs/private-https-deployment.md#manual-certificate-renewal).
- [x] Document how to issue a replacement with app.home in its Subject Alternative Name from the same private CA and import the replacement and its matching key into Nginx Proxy Manager. Keep the CA signing key on the issuing machine.
- [x] When renewal is performed, verify that the proxy serves the replacement and that the Pixel trusts https://app.home using its existing CA root. Record the result and the replacement’s expiry.

## Comments

Verified the runbook's issuance commands with OpenSSL 3.5.9 in a disposable directory. Both the initial and replacement certificates validated for `app.home` under the same test CA and had distinct fingerprints.

The operator confirmed the live renewal check in the runbook on the physical Pixel. The replacement expiry date was not supplied in the acceptance report.
