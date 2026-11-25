# Deploy Home at https://app.home

Home runs on the Windows PC with its SQLite database and local Paseo connection. Nginx Proxy Manager on Proxmox serves HTTPS and forwards HTTP to Home on port 3030. Both home Wi-Fi and Tailscale use `https://app.home`. Anyone who can access the proxy host can read and change Home data and start AI runs. Restrict access to the existing LAN and tailnet, and keep the proxy off public ingress.

## Windows listener and firewall

Reserve the Windows PC's LAN IPv4 address and the LAN address used to reach Nginx Proxy Manager. Identify the proxy's source IPv4 address as seen by Windows. Depending on the container network, this can be the Proxmox host's address or the container's address. Verify the Windows LAN interface uses the Private network profile and that inbound traffic is blocked by default. Review existing inbound allow rules for TCP 3030 and Node.js on that interface. Remove or narrow any broader rule that would also allow this listener.

In an elevated PowerShell on the Windows PC, substitute the two addresses and add the scoped rule. [Microsoft New-NetFirewallRule reference](https://learn.microsoft.com/en-us/powershell/module/netsecurity/new-netfirewallrule)

```powershell
$windowsLanIp = '<Windows LAN IPv4>'
$proxySourceIp = '<proxy source IPv4 seen by Windows>'
New-NetFirewallRule -DisplayName 'Home backend from Nginx Proxy Manager' `
  -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3030 `
  -LocalAddress $windowsLanIp -RemoteAddress $proxySourceIp -Profile Private
```

For first deployment acceptance, start with a fresh SQLite file before enabling reminders for regular use. For a repeat check on an existing deployment, Chrome shares its `https://app.home` push subscription across database changes. If reminders are enabled, use **Home** → **Disable reminders** in the usual Pixel app while the normal database is still running. Confirm the button reads **Enable reminders** and record that you need to restore reminders after the check.

From the Home checkout, build and start the app in a regular PowerShell. Choose a fresh disposable SQLite path for each run and keep the same VAPID key pair. Follow the [Pixel reminders setup](../README.md#pixel-reminders) to create the key file.

```powershell
npm ci
npm run build
$env:HOME_HOST = '<Windows LAN IPv4>'
$env:HOME_PORT = '3030'
$env:HOME_DATABASE_PATH = 'data/home-private-https-check.sqlite'
node --env-file=data/home-reminders.env src/server/main.ts
```

For regular use, set `HOME_DATABASE_PATH` to the normal database path. If you are running without reminders, use `npm start` with the same listener settings. Keep Home running and the PC awake.

From the proxy's network context, request `http://<Windows LAN IPv4>:3030/` and `http://<Windows LAN IPv4>:3030/api/reminders`. Expect HTML and JSON respectively. From another LAN device, try the same backend port and confirm it is unreachable. A Windows client can use `Test-NetConnection <Windows LAN IPv4> -Port 3030` and check that `TcpTestSucceeded` is false.

## DNS and proxy host

1. In the existing local DNS, create or verify the `app.home` A record pointing to the LAN address that serves Nginx Proxy Manager. Remove any stale `app.home` AAAA record if the proxy is served only over IPv4. On home Wi-Fi, confirm a client using its regular DNS resolves the correct proxy address.
2. Confirm the existing Tailscale DNS configuration gives tailnet clients the same answer for `app.home`. Confirm the approved subnet route and tailnet policy let the Pixel reach the proxy's LAN address on TCP 443 and the private DNS resolver when needed.
3. In Nginx Proxy Manager, create a Proxy Host for `app.home`. Set Scheme to `http`, Forward Hostname / IP to the Windows LAN IPv4 address, and Forward Port to `3030`. Keep the host private using the existing LAN and tailnet controls.

## Private CA and server certificate

Run these commands on the issuing machine with OpenSSL 3 in PowerShell. Work in a private directory outside the repository. Create the root once and back up its public certificate and encrypted signing key in private storage on the issuing machine. OpenSSL prompts for the signing key passphrase. [OpenSSL req reference](https://docs.openssl.org/3.3/man1/openssl-req/)

```powershell
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -aes-256-cbc -out home-ca.key
openssl req -new -x509 -sha256 -days 3650 -key home-ca.key -out home-ca.crt -subj '/CN=Home Private CA' -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' -addext 'keyUsage=critical,keyCertSign,cRLSign' -addext 'subjectKeyIdentifier=hash'
openssl x509 -in home-ca.crt -outform DER -out home-ca.cer
```

Issue the first server certificate as follows. On renewal, use a new `$leaf` name and the original `home-ca.crt` and `home-ca.key`. Confirm the CA remains valid through the end of the new certificate's intended lifetime. [OpenSSL x509 reference](https://docs.openssl.org/3.5/man1/openssl-x509/)

```powershell
$leaf = 'app.home-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
@'
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:app.home
subjectKeyIdentifier=hash
authorityKeyIdentifier=keyid,issuer
'@ | Set-Content -Encoding ascii app.home.ext
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$leaf.key"
openssl req -new -sha256 -key "$leaf.key" -out "$leaf.csr" -subj '/CN=app.home'
openssl x509 -req -sha256 -days 365 -in "$leaf.csr" -CA home-ca.crt -CAkey home-ca.key -CAcreateserial -extfile app.home.ext -out "$leaf.crt"
openssl verify -purpose sslserver -verify_hostname app.home -CAfile home-ca.crt "$leaf.crt"
openssl x509 -in "$leaf.crt" -noout -ext subjectAltName -enddate -fingerprint -sha256
```

The verify command should return `OK` and the SAN should include `DNS:app.home`. In Nginx Proxy Manager, add a **Custom** SSL certificate. Upload the leaf `.crt` as the certificate and its matching `.key` as the certificate key. Leave the intermediate certificate field empty for this directly signed leaf. Keep `home-ca.key` on the issuing machine. Edit the `app.home` proxy host, select the custom certificate under SSL, and enable **Force SSL**.

From home Wi-Fi, use a client that can validate the private CA. For example, use these PowerShell commands from a machine with curl and the public `home-ca.crt` file. Confirm the app and API respond through the proxy.

```powershell
curl.exe --fail --cacert home-ca.crt https://app.home/
curl.exe --fail --cacert home-ca.crt https://app.home/api/reminders
```

## Physical Pixel acceptance

Use the disposable database and the same VAPID keys throughout acceptance. In the applicable ticket under `.scratch/private-https-deployment/issues/`, record the date, Pixel model and Android version, network, and pass or fail for each check. Keep the physical results in a dedicated note apart from desktop or emulator results. Record any failure and its exact symptom.

1. Skip this step if the Pixel already trusts the private CA root. Transfer the public `home-ca.cer` to the Pixel. In Settings, open **Security & privacy** → **More security settings** → **Encryption & credentials** → **Install a certificate** and choose **CA certificate**. Select the root file. [Pixel security settings](https://support.google.com/pixelphone/answer/2824802)
2. Connect to home Wi-Fi and turn Tailscale off. Open `https://app.home` in Chrome and confirm there is no certificate warning. Install Home from Chrome if needed, then open it from its icon. Confirm a blank Capture opens. Save a disposable fragment, record its exact wording, and enable reminders.
3. Turn Wi-Fi off, confirm cellular data is active, and turn Tailscale on. Open the same installed app and confirm access to `https://app.home` without a certificate warning. Open **Home** → **Library** → **Captures** and reopen the test Thread. Compare its wording with the original.
4. Keep the current subscription enabled. Close Home, lock the Pixel, and stop the Windows service. Use the [existing reminder test](../README.md#pixel-reminders) to age the test activity by eight days and restart the service with the same disposable database, listener settings, and VAPID keys. On cellular with Tailscale still on, confirm the reminder arrives and tapping it opens the installed Home app. Restart Home again and check for duplicate delivery.
5. While the disposable database is still running, choose **Home** → **Disable reminders** in the test app. Confirm the button reads **Enable reminders** and Home shows no subscription removal error. Restart Home with the normal database. If regular reminders were enabled before the check, reopen Home on the usual Pixel and choose **Enable reminders**. Confirm the button reads **Disable reminders**.

## Manual certificate renewal

Record the SHA-256 fingerprint and expiry of the certificate served by the proxy after installation and after each renewal. Set a calendar reminder before expiry. From a PowerShell client with OpenSSL and the public root, fetch the active certificate with SNI and verify the chain and hostname. The connection output should report successful verification.

```powershell
$servedCertificate = '' | openssl s_client -connect app.home:443 -servername app.home -CAfile home-ca.crt -verify_hostname app.home -verify_return_error
$servedCertificate | openssl x509 -noout -enddate -fingerprint -sha256
```

Before expiry, repeat the server certificate issuance using the same CA. Add the replacement and its matching key as a new Custom certificate, then select it on the `app.home` proxy host and save. Record the fingerprint and expiry from the live endpoint and compare both with the replacement file. Open `https://app.home` on the Pixel with its existing root and confirm there is no certificate warning. Record the result and replacement expiry in ticket 05.

If the replacement fails verification while the prior certificate is still valid, select the previous certificate on the proxy host while you correct the replacement.
