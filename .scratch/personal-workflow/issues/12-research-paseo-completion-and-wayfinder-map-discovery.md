# Research Paseo completion and Wayfinder map discovery

Type: research
Status: resolved
Blocked by: 06, 07, 08

## Question

What contract can the personal workflow app use to receive a final AI report from Paseo and associate the correct Wayfinder map with its source Capture?

- Investigate how the app can observe an app-started Paseo session, distinguish a completed deliverable from a finished turn that needs follow-up, and retrieve the final report. Cover recovery after the app restarts or disconnects and how to avoid duplicate reports.
- Investigate how an app-started Wayfinder session can return a reference to the map it creates in the configured tracker. Cover what the reference needs to identify in the local Markdown tracker and how the app could reopen it reliably from the source Capture.

Check the supported interfaces and current repository conventions. Identify what Paseo and Wayfinder provide directly and what the app would need to define. Record evidence, open questions, and the smallest integration check for each path.

## Answer

- Use the Paseo TypeScript SDK from the Home backend. Persist a run ID and its source record before launch, correlate creation retries with that ID, and save the host, workspace, and agent IDs. On restart, reconnect to that agent and reconcile transcript history with live events.
- Require a validated, run-correlated final report from the expected agent after a successful turn. Keep the task open while the agent needs a reply or permission, or until a final report can be recovered. Save the report, mark the task done, and make it available on Home for review in one idempotent SQLite transaction.
- After Wayfinder charts a map, have the same session explicitly return its run ID and the exact tracker-relative map path. Validate the file against the configured checkout and persist a named link on the source Capture. Allow an explicit no-map outcome after the interview. Use the saved checkout and path to reopen the map from Home on the Pixel.
- Confirm the contract with a two-turn report that completes while Home is disconnected, then replay recovery twice. Separately chart a map from a test Capture with a similarly titled map present and verify that the correct map and child ticket reopen after restart. The SDK and tracker behavior were researched. These live checks remain part of the integration work.

[Evidence, recovery options, and minimum integration checks](../paseo-completion-and-wayfinder-map-discovery-research.md)
