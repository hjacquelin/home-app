# Choose how to keep revisit history and run AI tasks

Type: grilling
Status: resolved
Blocked by: 03, 05

## Question

Given the chosen [home view](03-define-the-home-view.md) and [phone capture setup](05-choose-the-phone-capture-setup.md), where should the first experiment keep captures, reflections, takeaways, approved plans, and linked tasks? Decide how AI should access that context when asked, how the user starts AI-owned tasks, and how results and completion are recorded so the topic can be reopened later. Use the agreed behavior in [Choose how to revisit a capture](02-choose-how-to-revisit-a-capture.md) to decide which capabilities the setup needs.

## Comments

- The user wants the experiment to start with a connected Paseo integration. The app should link to the Paseo session and make the final result or report available from the linked task.
- The app is the proposed default home for revisit history. The user wants room for some Projects to have dedicated repositories. The split between app records and repo contents is open.
- The user wants AI to have access by default to the Captures and Projects in the same grouping, with the option to add other context on demand. The names of the app and the grouping are open.
- Paseo documents starting an agent and reading its reply through the SDK. A native `paseo://h/<serverId>/agent/<agentId>` session link is a candidate for **Open in Paseo**. Verify that a tap from the app opens the correct session on the Pixel with the corresponding host connected. [SDK quickstart](https://paseo.sh/docs/sdk/quickstart.md) · [Session links discussion](https://github.com/getpaseo/paseo/discussions/5797)
- The user confirmed that an AI-owned task stays open while Paseo is waiting for their input. Once the final report is saved on the task, the task becomes done and the report appears on Home awaiting review.
- The user chose the current Home repo and its Paseo project as the default home for app data and work. An app Project can explicitly use a separate repo and corresponding Paseo project. The app still provides the way back to the source Capture, linked tasks, Paseo sessions, and final reports.
- The user proposed grouping sessions by Capture or app Project in Paseo workspaces. A workspace can hold multiple sessions. Confirm when to create and reuse a workspace.

## Answer

- A Capture or an app Project can start a Topic. More Captures can be added to an existing Topic. Opening a Topic shows its Thread, including its Captures, Reflections, Takeaways, approved plans, and linked tasks and results.
- Use the current Home repo and its Paseo project by default. A Topic gets one Paseo workspace on first AI use. Reuse it as the Topic grows, and start separate agent sessions in that workspace as needed. A Topic with a dedicated repo uses the corresponding Paseo project. Keep the Topic reachable from the app in either case. Leave the storage format, directory layout, and workspace creation mechanism to implementation.
- Give AI the current Topic as its working context, including the selected task when running one, and allow the user to bring in context from another Topic on demand.
- **Run with AI** explicitly starts a connected Paseo session and adds its link to the task. Aim for the native Paseo app on the Pixel. A browser link to the same session is an acceptable fallback for the experiment. Verify both paths on the Pixel using the configured host connection. Check whether the browser fallback needs the daemon's web UI to be reachable on the local network. [Paseo SDK quickstart](https://paseo.sh/docs/sdk/quickstart.md) · [Paseo session links discussion](https://github.com/getpaseo/paseo/discussions/5797) · [Paseo web UI](https://paseo.sh/docs/web-ui.md)
- Keep the AI-owned task open while Paseo needs the user's input. Save the final report on the task before marking it done and showing the report on Home for review. The report and session link remain available from the task afterward.
