# Home

Home saves Captures from the Pixel to SQLite on the personal PC. It serves the app and its API on a single origin.

## Run on the PC

With Node.js 24 LTS, run these commands from the repository root.

```powershell
npm ci
npm run build
npm start
```

Home listens on `127.0.0.1:3030` and saves to `data/home.sqlite`. Set `HOME_PORT` to change the port and `HOME_DATABASE_PATH` to store SQLite elsewhere on the PC.

On the PC's configured tailnet, check that its policy permits the intended Pixel to reach the PC over HTTPS. Run `tailscale serve 3030` in a second terminal and use the HTTPS address it prints. Keep Home running and the PC awake while testing. [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)

On the Pixel, open the HTTPS address in Chrome and install Home from the browser menu. Open Home from its icon and confirm it starts on a blank Capture. Use Gboard's microphone in **Your thought**, save a fragment, and check that the Topic shows the original wording. Open **Home**, then **Captures** under **Library**, and verify the fragment opens again.

## Pixel reminders

Run `npx --no-install web-push generate-vapid-keys` once from the PC. Save the generated keys in `data/home-reminders.env` on the PC and use the same pair across restarts. Use your contact email for `HOME_VAPID_SUBJECT`.

```dotenv
HOME_VAPID_SUBJECT=mailto:you@example.com
HOME_VAPID_PUBLIC_KEY=<generated public key>
HOME_VAPID_PRIVATE_KEY=<generated private key>
```

Start Home with `node --env-file=data/home-reminders.env src/server/main.ts`. In the installed Pixel app, open **Home**, choose **Enable reminders**, and allow notifications. Home remembers one Chrome subscription. **Disable reminders** removes it.

A Capture save or deliberate Topic revisit starts a seven-day inactivity period. Home checks for a due reminder at startup and every five minutes. Chrome's push service can queue the reminder for up to five minutes. The notification opens Home and its message is stored in the service worker.

To test delivery on a locked Pixel, use a fresh test database and configure the same tailnet HTTPS access. Set `$env:HOME_DATABASE_PATH = 'data/home-reminders-check.sqlite'` before starting the service. Enable reminders on the installed PWA, save a test Capture, close the app, and lock the phone. Stop Home and run this command against the test database to simulate eight elapsed days.

```powershell
node --input-type=module -e "import { DatabaseSync } from 'node:sqlite'; const db = new DatabaseSync(process.env.HOME_DATABASE_PATH); db.prepare('UPDATE captures SET created_at = ?').run(new Date(Date.now() - 8 * 86_400_000).toISOString()); db.close();"
```

Restart Home with the test database and the same key pair. Confirm one generic Home notification appears on the locked phone and tap it to open Home. Restart the service again and check for duplicate delivery. Disable reminders in the test app before switching back to the normal database.

## Tests

```powershell
npm test
npx playwright install chromium
npm run test:e2e
npm run test:mutation
```

Set `HOME_TEST_CHROME_PATH` to an installed Chrome executable to use it for the Playwright checks.
