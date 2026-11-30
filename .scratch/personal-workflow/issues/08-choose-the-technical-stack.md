# Choose the technical stack for the experiment

Type: grilling
Status: resolved
Blocked by: 05, 06, 07, 09, 10

## Question

What technical stack should the app use for the first everyday experiment? Decide how the Pixel opens and saves a Capture, where Captures and Threads are stored, and how the app reaches Paseo to open sessions and retrieve final reports. Settle the runtime and hosting constraints before selecting the frameworks and storage.

## Comments

- The user confirmed that the first experiment can depend on the Paseo host being awake and reachable when saving a Capture.
- The user chose an installable web app on the Pixel and confirmed access must be private. Tailscale is already configured on the Pixel and local network.
- After reviewing [Compare app storage options](09-compare-app-storage-options.md), the user chose host-local SQLite.
- The user chose [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) for private HTTPS access from the Pixel. Verify Serve can run on the host and confirm access with the tailnet policy.
- Keep the native Paseo app paired over its existing [encrypted relay](https://paseo.sh/docs/connectivity). The Home backend can use the [Paseo SDK](https://paseo.sh/docs/sdk/quickstart) locally on the host. Test opening the linked session from the installed app on the Pixel.
- The first host is the user's personal computer. The user is considering keeping that PC for development and later deploying a production instance to an always-on mini-PC running Proxmox, with lightweight CI/CD.
- The user agreed to run the experiment on their PC first, keep the SQLite path, Home repo path, and Paseo endpoint configurable, and defer CI/CD until a possible move to the Proxmox mini-PC. Verify existing Paseo session links during any move.
- [Compare web app stacks](10-compare-web-app-stacks.md) is complete. The framework choice is open.
- Across framework options, Home needs to persist Paseo session IDs and recover missed results after a restart or reconnect. A completed turn can still ask the user a question, so task completion also needs an explicit final report signal. [Paseo SDK events](https://paseo.sh/docs/sdk/events).
- The user wants to practice strong automated testing and prefers Fallow for mutation testing. Proposed setup is React/Vite and Fastify with Vitest for domain and API integration tests, isolated SQLite and a fake Paseo adapter, Fallow for mutation testing of domain rules, and Playwright for the main browser flows. Validate Fallow against the chosen Vitest version at project setup.

## Answer

- Build a TypeScript PWA with React and Vite. Its Pixel home-screen entry opens a blank Capture for typing or Gboard dictation. Confirm the save after it commits.
- Run one Node.js 24 LTS service with Fastify on the personal PC. Serve the built app and same-origin API together. Use Tailscale Serve for private HTTPS and restrict access through the tailnet policy.
- Store Captures, Thread records, tasks, and final reports in host-local SQLite. Keep links to the existing Wayfinder records. Use consistent SQLite backups and verify a restore.
- Connect the backend to the local Paseo daemon using its TypeScript SDK. Keep the native app on its existing relay. Persist session IDs, recover missed results after reconnect or restart, and leave the task open while waiting for the user. Save an explicit final report and complete the task in one transaction. Verify session links from the Pixel.
- Use Vitest for domain and API integration tests, Fastify injection with isolated SQLite and a fake Paseo adapter, Fallow for mutation testing of domain rules, and Playwright for key browser flows. Check Vitest compatibility with Fallow when setting up the project. Verify PWA installation and Gboard on the Pixel.
- Keep the SQLite path, Home repo path, and Paseo endpoint configurable. Deploy on the PC first. Revisit lightweight CI/CD and Proxmox deployment when moving to the mini-PC, and verify existing Paseo session links during the move.

See [the framework comparison](../web-stack-research.md) and [the storage comparison](../storage-research.md) for the trade-offs.
