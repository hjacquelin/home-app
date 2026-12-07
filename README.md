# Home

Home saves Captures from the Pixel to SQLite on the personal PC. It serves the app and its API on a single origin.

## Run on the PC

With Node.js 24 LTS, run these commands from the repository root.

```powershell
npm ci
npm run build
npm start
```

Home defaults to `127.0.0.1:3030` and saves to `data/home.sqlite`. Set `HOME_HOST` to choose the listening address, `HOME_PORT` to change the port, or `HOME_DATABASE_PATH` to store SQLite elsewhere on the PC.

`npm start` loads the optional local files `data/home-reminders.env` and `data/home-draft.host.env` in that order. If a key appears in both files, the second file wins. Variables already set in your shell take precedence over both files.

For the private HTTPS deployment, replace the example address with the Windows PC's LAN IPv4 address and run these commands from the repository root after building Home.

```powershell
$env:HOME_HOST = '192.168.1.50'
$env:HOME_PORT = '3030'
npm start
```

Nginx Proxy Manager forwards `https://app.home` to this HTTP listener. Follow the [private HTTPS deployment guide](docs/private-https-deployment.md) to configure the proxy, Windows Firewall, and the Pixel.

## Back up and restore SQLite

Take a consistent snapshot with Node's SQLite Online Backup API while Home is running. Supply the database path that Home actually uses. The default is shown here.

```powershell
node src/server/database-copy.ts backup data/home.sqlite backups/home-2026-11-25.sqlite
node src/server/database-copy.ts restore backups/home-2026-11-25.sqlite data/home-restored.sqlite
```

Use a fresh destination on a local volume that supports hard links (for example, NTFS). Each command checks SQLite integrity before publishing the destination and refuses an existing destination or SQLite sidecar. Keep a copy of the completed backup off the PC in private storage. Keep the tracker checkout and Paseo configuration available separately. The snapshot preserves their references, and opening those links still requires the referenced files and sessions.

For a restore drill, start Home on the restored file on a separate port and open the expected Capture, map, Spec, Initiative, report, and ticket links. Use an isolated test setup if the database contains active Paseo work or push subscriptions because starting Home can resume that work. To switch the regular service to a verified restore, stop it, set `HOME_DATABASE_PATH` to the restored file, and restart. Keep the previous database at its original path so you can switch back.

## AI tasks in Paseo

Home connects to the local Paseo daemon at `ws://127.0.0.1:6767/ws` and creates one Paseo workspace per Topic on first AI use. The repo defaults to the directory where Home runs. Set `HOME_PASEO_ENDPOINT` and `HOME_REPO_PATH` to override those defaults. Set `HOME_PASEO_PROJECT_ID` to choose a Paseo project explicitly, or let Paseo infer it from the repo. Set `HOME_PASEO_CODEX_MODEL` to override the daemon’s default Codex model.

In a Topic, add an AI-owned task and choose **Run with AI**. Continue any questions or permission requests in the linked Paseo session. Home queues a validated report after the task completes. Open the report from Home or the Topic, then choose **Mark as reviewed** to return to that view.

On the paired Pixel, open both **Open in Paseo** and **Open Paseo in browser** and verify they land on the same test session.

## Wayfinder exploration

Choose **Explore with Wayfinder** from a Topic’s **+ Add** menu and continue the interview in Paseo. Home saves a named map link in the Thread when Wayfinder returns its reference. Open the map there to read it and follow its child tickets. When the exploration folder contains a spec.md, choose **Open Spec** from the map. If the reference is unavailable, use **Link a Wayfinder map** and enter its exact tracker-relative path.

Wayfinder uses the checkout configured by `HOME_WAYFINDER_TRACKER_PATH`, or the same repo as `HOME_REPO_PATH` by default. Use the persistent checkout where the tracker Markdown lives.

## Draft Initiative tickets

The [ticket drafting ADR](docs/adr/0003-isolate-paseo-ticket-drafting.md) records why Home uses a separate Paseo host for this workflow.

Ticket drafting uses a separate Paseo host. The regular Home daemon can still run ordinary AI tasks. Codex's read-only settings apply to the provider process. Enforce the boundary on the draft host as well, since daemon tools can have their own write access. Use a container, VM, or separate account with an isolated checkout. Keep the real tracker, Home database, and tracker credentials out of its write reach. Disable Paseo delegation, plugin tools, and external tracker tools on the draft host, and prevent the drafting process from calling Home or controlling either Paseo daemon. Verify those restrictions after a session resumes. [Paseo provider options](https://paseo.sh/docs/sdk/provider-options)

Pair the draft host with your Paseo client and connect Home to it over a private, trusted connection. Set `HOME_PASEO_DRAFT_ENDPOINT` to its WebSocket URL, `HOME_PASEO_DRAFT_HOST_ID` to its server ID, and `HOME_PASEO_DRAFT_PROJECTS` to a JSON object that maps each real repository path to its isolated checkout. For a password-protected daemon, supply its password to Home through `HOME_PASEO_DRAFT_PASSWORD`. If the host serves its own Paseo web UI, set `HOME_PASEO_DRAFT_BROWSER_ORIGIN` to its HTTP or HTTPS origin for browser session links. Keep the approved Spec and tracker instructions readable in the isolated checkout. An optional `projectId` selects the corresponding project on the draft host.

```json
{"C:/Projects/Gate":{"repository":"/draft/gate","projectId":"<draft-paseo-project-id>"}}
```

In Home, link and approve the Spec, then choose **Draft implementation tickets** and **Run with AI**. Open the session in Paseo, review or revise the proposal there, and send its exact `Approve tickets <hash>` command as a standalone reply. Home publishes that revision to the Initiative's local Markdown tracker and links the report, tickets, and session in the Thread. If Home disconnects during approval, it can recover the approval when Paseo retains a completed turn in its timeline. The real repository must declare the supported tracker layout in `docs/agents/issue-tracker.md`.

Dedicated repos can be configured before the Initiative's first AI run. Set `HOME_INITIATIVE_PROJECTS` to a JSON object keyed by the Initiative's Topic ID (the last part of its Home URL). Each entry takes an absolute `repository` path and an optional Paseo `projectId`. For example, `{"<topic-id>":{"repository":"C:/Projects/Gate","projectId":"<paseo-project-id>"}}`. An Initiative without an entry uses the Home repo and project defaults.

## Pixel reminders

Run `npx --no-install web-push generate-vapid-keys` once from the PC. Save the generated keys in `data/home-reminders.env` on the PC and use the same pair across restarts. Use your contact email for `HOME_VAPID_SUBJECT`.

```dotenv
HOME_VAPID_SUBJECT=mailto:you@example.com
HOME_VAPID_PUBLIC_KEY=<generated public key>
HOME_VAPID_PRIVATE_KEY=<generated private key>
```

Start Home with `npm start`. In the installed Pixel app, open **Home**, choose **Enable reminders**, and allow notifications. Home remembers one Chrome subscription. **Disable reminders** removes it.

A Capture save or deliberate Topic revisit starts a seven-day inactivity period. Home checks for a due reminder at startup and every five minutes. Chrome's push service can queue the reminder for up to five minutes. The notification opens Home and its message is stored in the service worker.

To test delivery on a locked Pixel, use a fresh test database at the configured HTTPS origin. For a standalone reminder check, set `$env:HOME_DATABASE_PATH = 'data/home-reminders-check.sqlite'` before starting the service. Enable reminders on the installed PWA, save a test Capture, close the app, and lock the phone. Stop Home and run this command with `HOME_DATABASE_PATH` still pointing to the test database. It ages both saved Captures and Topic revisits by setting their timestamps to eight days ago.

```powershell
node --input-type=module -e "import { DatabaseSync } from 'node:sqlite'; const db = new DatabaseSync(process.env.HOME_DATABASE_PATH); const past = new Date(Date.now() - 8 * 86_400_000).toISOString(); db.exec('BEGIN'); db.prepare('UPDATE captures SET created_at = ?').run(past); db.prepare('UPDATE topic_revisits SET visited_at = ?').run(past); db.exec('COMMIT'); db.close();"
```

Restart Home with the test database and the same key pair. Confirm one generic Home notification appears on the locked phone and tap it to open Home. Restart the service again and check for duplicate delivery. Disable reminders in the test app before switching back to the normal database.

## Personal workflow dogfood check

Playwright uses a disposable tracker, SQLite files, and a fake Paseo adapter. To use the original Wayfinder map, decision ticket, and Spec in the fixture, set `HOME_DOGFOOD_EXPLORATION_PATH` to the folder that contains those files.

```powershell
$env:HOME_DOGFOOD_EXPLORATION_PATH = 'C:/Projects/Home/.scratch/personal-workflow'
npm run test:e2e -- e2e/personal-workflow.spec.ts
```

The ticket 13 run in desktop Chrome with the Pixel 7 viewport used copies of those original documents and a synthetic Capture. It verified that Library → Captures leads to the saved wording, map, decision ticket, and Spec. Library → Initiatives leads to the linked work, report, Paseo session reference, and separate fixture implementation ticket. An online backup taken before clearing Active restored the earlier Active selection and the same workflow records and links.

The physical Pixel checks are pending. After time away, start from Home with a short cue. Record where you look first, whether and when you switch Library sections, and which links help you get back to the exploration or implementation. The automated journey follows a scripted route and supplies no observations about how you return after time away.

## Tests

In a fresh Windows worktree, run `./scripts/setup-worktree.ps1` in PowerShell to resolve Node.js 24, install the locked dependencies, and check the Playwright browser. Run the following commands in the same shell to reuse its PATH and browser settings.

```powershell
npm test
npx playwright install chromium
npm run test:e2e
npm run test:mutation
```

Set `HOME_TEST_CHROME_PATH` to an installed Chrome executable to use it for the Playwright checks.

### Pre-commit checks

With Node.js 24 on your PATH, install the dependencies and enable the repository hooks once per clone.

```sh
npm ci
git config --local core.hooksPath .githooks
```

If your Git client uses a different PATH, set `git config --local home.nodePath "<absolute path to Node.js 24>"`.

The pre-commit hook runs Fallow's staged audit, then mutation testing on the staged application-code lines. Vitest runs against a temporary copy of the entire Git index, including staged tests and configuration. It uses the dependencies installed by `npm ci`. Unstaged and untracked files stay out of the run. The hook skips mutation testing when there are no eligible mutants and blocks when eligible mutants exist but none were tested.

At least 80% of tested mutants must be killed by test failures. Survivors, timeouts, flaky outcomes, and runtime errors count in the tested total. Incomplete runs and baseline or runner failures block the commit. The hook prints the counts and the path to its JSON report in the system temporary directory.

If Fallow times out during runner setup, retry in the same shell with `HOME_MUTATION_CONCURRENCY` to limit workers or `HOME_MUTATION_SETUP_TIMEOUT_SECONDS` to extend the setup deadline. Both accept positive integers. With neither set, Fallow uses half the logical cores and a two-minute setup deadline. The hook prints the overrides used for the run, and the same verification rules apply.

```sh
npm run test:mutation:staged
npx --no-install fallow mutation tasks --report "<report path printed by the hook>"
```

Use the first command to rerun just the staged mutation check. The second lists surviving and uncovered mutants. Use `npm run test:mutation` for a separate project-wide run.
