# Known issues

## Topic actions

These findings are open as of the [Topic actions spec](../.scratch/topic-actions/spec.md) review at `4159ba3`.

### Behavior

- **Initiative creation can duplicate a submission.** If the server creates an Initiative and the response is lost, retrying the same submission creates a second Initiative and Topic. Separate intentional submissions can still share an originating Topic. [Initiative store](../src/server/initiative-store.ts)
- **Retrying a joined Wayfinder request can start a second exploration.** A request made while another run is active returns that run without recording the new request ID. If the response is lost and the first run finishes before the retry, the retry starts a new Paseo session. [Wayfinder store](../src/server/wayfinder-store.ts)
- **Replaying a finished Wayfinder request can delay Topic deletion.** The server contacts Paseo again for an already settled request. If that call is still pending when the user archives and tries to delete the Topic, deletion can return `409` until the call settles. [Wayfinder launch](../src/server/wayfinder.ts)
- **A legacy Capture run and a Topic run can link the same map twice.** The duplicate check still distinguishes Capture-owned and Topic-owned links, so the same tracker map can appear twice in one Thread. [Wayfinder store](../src/server/wayfinder-store.ts)
- **The AI launch prompt still mentions a selected Capture.** A Topic-scoped launch can contain zero Captures, yet the SDK still refers to a selected Capture in the prompt. [Paseo SDK](../src/server/paseo-sdk.ts)
- **An open tab can lose a Wayfinder backlink across an upgrade.** The previous client reads `captureUrl` when reopening a saved map or ticket. The new response returns `source`. Reloading the tab restores the backlink. [Wayfinder document response](../src/server/wayfinder.ts)
- **Canceling a Wayfinder turn can leave deletion blocked.** A canceled turn remains `unfinished`. Permanent Topic deletion waits for the exploration to reach `completed` or `no-map`. This behavior predates Topic-level launches. [Wayfinder cancellation](../src/server/wayfinder.ts) · [Topic deletion guard](../src/server/workflow-store.ts)

### Verification and maintenance

- **The legacy Wayfinder browser test bypasses the schema upgrade.** It sets a Capture reference on a row created with the new schema. Coverage is still needed for rebuilding the old table, preserving the original session, and reopening an imported map and ticket. [Wayfinder browser tests](../e2e/wayfinder.spec.ts)
- **Retired launch tests leave gaps for Wayfinder and Initiative.** Direct checks with valid Topic and Capture IDs returned `404` for all three retired routes. The automated Wayfinder check uses a random Capture ID, and Initiative lacks an equivalent test. Thinking already tests its retired route with a valid Capture. [Wayfinder lifecycle tests](../src/server/wayfinder-lifecycle.test.ts) · [Initiative tests](../src/server/initiative.test.ts) · [Thinking tests](../src/server/thinking.test.ts)
- **The Wayfinder launch handler still accepts a Capture parameter.** Its only route is Topic-scoped and cannot supply that parameter. [Wayfinder launch](../src/server/wayfinder.ts)
