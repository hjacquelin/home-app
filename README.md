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

## Tests

```powershell
npm test
npx playwright install chromium
npm run test:e2e
npm run test:mutation
```

Set `HOME_TEST_CHROME_PATH` to an installed Chrome executable to use it for the Playwright checks.
