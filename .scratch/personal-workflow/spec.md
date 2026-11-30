# Personal workflow experiment

Status: resolved

## Problem Statement

I want to save thoughts as they occur around the house, even when all I have is a fragment. Requiring me to name, categorize, or act on a thought makes it harder to save. Past notes rarely got revisited. I want to be able to pick up a thought when I choose, see what happened since I last looked, and decide whether to reflect, explore with AI, or start work. I also want to learn where I actually get stuck in that process.

## Solution

Run a single-user experiment with Home on the personal PC and an installed web app on the Pixel. The Pixel home-screen entry opens directly to Capture. Home puts AI reports awaiting review and chosen work within reach, and Library provides a way back to past Captures and Initiatives. Each Topic opens to a Thread that keeps the original wording and the history of what followed. Use Paseo when the user chooses to think something through or run a task. Use the personal workflow effort itself to try finding related exploration and implementation after time away.

## User Stories

1. As the person capturing a thought, I want a Pixel home-screen entry that opens a blank Capture, so that I can save a fragment as it occurs.
2. As the person capturing a thought, I want to type or dictate into the same field, so that I can use whichever is easier in the moment.
3. As the person capturing a thought, I want a single inbox across my life, so that I can save something before I know where it belongs.
4. As the person capturing a thought, I want to save text on its own, so that naming, categorizing, and planning can wait.
5. As the person capturing a thought, I want confirmation and the saved wording after a save, so that I know it landed.
6. As the person capturing a thought, I want to go Home or start another Capture from the saved Topic, so that I can leave or keep capturing.
7. As the person revisiting a Capture, I want to see its original wording, so that I can remember what I meant and leave when I choose.
8. As the person revisiting a Capture, I want to add a Reflection, so that I can record what I noticed even when there is no follow-up work.
9. As the person reflecting on a Capture, I want to save a Takeaway, so that I can reuse an insight later.
10. As the person returning to a Topic, I want to rename it and add related Captures, so that I can keep it recognizable as it grows.
11. As the person exploring a vague Capture, I want AI to begin with a focused question, so that I can clarify the thought at my own pace.
12. As the person exploring a concrete idea, I want AI to propose a task or help shape a plan, so that I can decide what work to take on.
13. As the person reviewing a proposal, I want to approve the linked work before it is created, so that my Thread reflects the work I chose.
14. As the person following up on a task, I want to see who owns it and whether it is done, so that I can decide who needs to act next.
15. As the person managing tasks, I want to mark any task done myself, so that I can record work completed outside Home.
16. As the person managing my own tasks, I want to decide whether to accept an AI completion suggestion, so that I control their status.
17. As the person assigning AI work, I want to start each run explicitly, so that I control my subscription usage.
18. As the person working with AI, I want it to use the current Topic and selected task, so that I can resume work with the relevant history.
19. As the person working with AI, I want to add context from another Topic when needed, so that I can make relevant connections myself.
20. As the person continuing an AI task, I want a link to the Paseo session and an open task while it needs my input, so that I can reply and continue.
21. As the person returning after a disconnect, I want Home to recover a final AI report, so that I can find work that finished while I was away.
22. As the person returning to Home, I want reports awaiting review at the top, so that I see completed AI work first.
23. As the person reading a report, I want to mark it reviewed when I choose and return to where I opened it, so that I can work through the queue without losing my place.
24. As the person revisiting a task, I want to find its reviewed report and session later, so that I can recover how the work was done.
25. As the person choosing what to focus on, I want one Active shortcut that I can switch or clear, so that Home opens the Topic I care about now.
26. As the person returning to unfinished work, I want the Active Topic's next task and an expandable view of other open tasks, so that I can pick something up without sorting everything.
27. As the person browsing Library, I want separate entries for Captures and Initiatives with meaningful previews, so that I can recognize an old thought or find ongoing work.
28. As the person reopening a Topic, I want a persistent resume summary above a chronological timeline, so that I can get oriented and then inspect what happened.
29. As the person exploring an idea in Wayfinder, I want its map and child tickets reachable from the source Capture, so that I can come back to the exploration before starting an Initiative.
30. As the person ready to start a body of work, I want to choose when to create a linked Initiative, so that saving and exploring a thought can remain optional.
31. As the person revisiting a Capture with an Initiative, I want to follow the existing link, so that later work extends the same Initiative.
32. As the person working on an Initiative, I want to follow links back to the source Capture and its exploration, so that I can recover why I started.
33. As the person starting a software or real-world Initiative, I want to add tasks before I have a Spec, so that I can act on a small idea when I am ready.
34. As the person shaping an Initiative, I want to link a Spec at creation or afterward and approve it when ready, so that I control the brief used for ticket drafting.
35. As the person drafting implementation tickets, I want to review the proposed breakdown in Paseo before publication, so that only the work I approve enters the configured tracker.
36. As the person working from a dedicated repo, I want the Initiative to use its Paseo project and tracker, so that implementation records live with the work and remain reachable from Home.
37. As the person returning after a week away, I want one phone reminder that opens Home, so that I can decide whether to resume or record what got in my way.
38. As the person reviewing the experiment, I want to reflect on my recent activity and what I remember, so that I can judge what helped me capture, start, or return.
39. As the person asking AI to review my usage, I want to choose the Captures and separately opt in to Reflections and Takeaways, so that I decide which material AI reads.
40. As the person preparing an AI review, I want to see what will be shared before sending, so that I can change my selection.
41. As the person learning from the experiment, I want to see recurring themes and friction and choose any follow-up tasks, so that I can try one small adjustment at a time.
42. As the person testing my own workflow, I want to find the original exploration and its implementation from short cues after time away, so that I can tell whether Library and the cross-links work for me.
43. As the person running Home privately, I want access from my Pixel over the tailnet, so that my personal Captures stay within my configured network access.

## Implementation Decisions

- Serve the TypeScript React/Vite PWA and same-origin API from one Fastify service on Node.js 24 LTS on the personal PC. Use Tailscale Serve for private HTTPS under the tailnet policy. The host must be awake and reachable to save. Keep the SQLite location, Home repo location, and Paseo endpoint configurable.
- Use host-local SQLite for Capture text, Topics, Thread history, Active selection, tasks, run state, reports, review state, and tracker references. Use consistent backups and verify a restore.
- Use Gboard dictation in the Capture text field. Treat the transcribed text as the original wording. Confirm after the save commits, then open the saved Topic with its wording. A failed save leaves the text available for retry. Follow the approved prototype for Home and Thread behavior.
- A Capture or an Initiative can start a Topic, and further Captures can join an existing Topic. A Thread retains the original Captures, Reflections, Takeaways, approved plans, tasks, and results. Use one layout for both kinds of Topic. Put related links at the relevant timeline events. Use original Capture text and Initiative summaries for their respective Library previews.
- In Focus on Home, show all AI reports awaiting review first and hide that section when empty. Follow with the Active Topic title and its next task, then expandable unfinished work grouped by Topic and Library entries for Captures and Initiatives. The user chooses the single Active Capture or Initiative and can change or clear it.
- Show pending reports in the Topic's resume summary and at their completion point in its oldest-to-newest timeline. Opening a report leaves it pending. Marking it reviewed removes its queue item and pending link, preserves the summary and reviewed timeline entry, and returns to the originating Home or Topic view.
- Offer **Think it through with AI** and **Add a reflection** on revisit. Ask a focused question for a vague Capture. Allow a task or plan proposal for concrete work, with explicit approval before creating linked tasks. Tasks record user or AI ownership. The user can close any task. AI can suggest completion of user-owned tasks.
- Create one Paseo workspace per Topic on first AI use and reuse it for separate sessions. Home's repo and Paseo project are the default. For an Initiative with a dedicated repo, use the corresponding Paseo project and keep the record accessible from Home. Supply the current Topic and selected task as context, with other Topics added at the user's request.
- Home is a standalone PWA. Its Fastify backend uses `@getpaseo/client` to connect to the local Paseo daemon, create or reuse the Topic's workspace, start sessions for user-requested AI actions, and observe or recover session output. The daemon runs the agent. Home validates and stores the result and owns task and review state. Keep the native Paseo app paired through its existing relay. **Run with AI** starts AI-owned tasks explicitly. Persist the run and source before launch, correlate launch retries with that run, and persist the host, workspace, and agent IDs. Link to the native session on the Pixel with a browser link to the same session as fallback. [Paseo TypeScript SDK](https://paseo.sh/docs/sdk.md)
- Reconcile transcript history and live events on restart or reconnect. Accept a validated final report correlated to the current run and expected agent with evidence of successful completion. Use an app-designated, atomically published result file as a durable completion signal if the live check shows transcript recovery cannot establish success. Leave the task open when input or permission is pending, completion is ambiguous, or the report is missing or invalid. In one idempotent transaction, save the accepted report, complete the task, and put the report in the Home review queue.
- For app-started Wayfinder, associate the run with the source Capture and configured tracker checkout. Require an explicit run-correlated map reference or no-map outcome. Validate the map's tracker-relative location, identity and existence in that checkout, then save its named link once. Use Home to reopen linked tracker Markdown and child tickets on the Pixel. When a reference is unavailable, allow explicit relinking.
- Start an Initiative explicitly and enforce one Initiative per source Capture. Disable **Start an Initiative** after creation. Link both directions and retain the Capture's Reflections and Takeaways in its Thread. The Initiative creation event links to the source Capture and any Spec linked at creation. Link to the map, Spec, and tickets where they live.
- Allow individual tasks with or without a Spec. Show **Link a Spec** when absent, **Approve Spec** for a linked draft, and **Draft implementation tickets** after the user approves the linked Spec. Use the same gate for software and real-world Initiatives.
- Draft implementation tickets through **Run with AI** in the Initiative's Paseo workspace by invoking the Matt Pocock `to-tickets` skill with the approved Spec reference. The user reviews the proposal in Paseo and approves before publication. Publish to the Initiative repo's configured tracker, with Home as the default. Complete the interactive tracker setup first when the chosen repo needs it. Keep implementation tickets separate from Wayfinder decision tickets and retain the session and report in the Thread.
- Deliver the phone reminder through Web Push to the installed Chrome PWA on the Pixel. Offer an **Enable reminders** action that requests notification permission and registers the Pixel subscription with Home. Store the subscription in SQLite and keep the VAPID private key on the PC. Provide an opt-out that removes the subscription from Home. Fastify makes an outbound HTTPS request to Chrome's push service. The service worker shows a generic notification even when the PWA is closed, and tapping it focuses or opens Home over Tailscale Serve. Keep Capture and Thread content out of the push payload. [Web Push overview](https://web.dev/articles/push-notifications-overview) · [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)
- Use the latest Capture save or deliberate Topic revisit as the start of the inactivity period. After seven elapsed days, the Fastify service sends at most one reminder for that period. Check at startup and periodically while running, so a sleeping or offline PC catches up when the service next runs and has internet access. Recheck eligibility before sending and persist the dispatch claim in SQLite to prevent duplicate sends across overlapping checks and restarts. Allow retries after definite transient rejections and suppress retries when acceptance is uncertain. Give queued pushes a short expiry and drop expired subscriptions when the push service rejects them permanently. A new save or revisit starts a fresh inactivity period.
- Use available save and revisit activity, optional Reflections, and the user's recollection to review what happened. Let the user leave the cause open when unsure. For content review, use only the Captures the user selects and the Reflections or Takeaways they separately include, with a preview before sending. Let the user choose which proposed tasks to create.

## Testing Decisions

- Assert what the user can see, do, and retrieve after reopening Home. Exercise persistence and integrations through their normal entry points. Cover duplicate delivery, retries, and restarts by checking the resulting records and visible state.
- Use Playwright for browser journeys based on the approved Pixel prototype. Cover capture and save confirmation, original wording on revisit, Reflection, Focus and Library, the single Active shortcut, report review from Home and Topic, source and Initiative navigation, and the Spec approval gate.
- Use Vitest with Fastify injection, isolated SQLite, and a fake Paseo adapter as the main integration seam. Cover approval before task creation, task ownership and explicit AI launch, run correlation and replay, report validation and atomic completion, exact map association, and the one-Initiative rule. Also cover selection and preview for AI review and a single reminder after a week away. Use targeted Vitest domain tests and Fallow mutation testing for domain rules, and verify that the chosen versions work together.
- On the PC and Pixel, verify Tailscale Serve access under the intended policy, PWA install and direct Capture launch, Gboard dictation, and native and browser Paseo links to the same session. Verify that a consistent SQLite backup restores the workflow records and their links.
- Use a controlled clock and fake push sender to verify opt-in, the seven-day threshold, catch-up at startup, duplicate suppression, and a new inactivity period after activity resumes. On the installed Pixel PWA, trigger a test push with the app closed and the phone locked, verify generic notification text, and tap through to Home on the tailnet.
- On the configured Paseo host, run the two-turn recovery check from the research. Have the first turn request input, finish the report while Home is disconnected, send another harmless follow-up, then reconnect and replay recovery twice. Verify one report, one completed task, and one review item. Check creation recovery after a lost response and verify that permission requests and canceled turns leave tasks open.
- In a disposable tracker checkout, chart a Wayfinder map with a similarly titled map already present. Restart Home around result delivery and verify that the source Capture opens the new map and its child ticket. Cover the no-map outcome and missing or out-of-checkout references. Exercise ticket drafting in a test tracker to verify the approved Spec is passed and publication follows user approval.
- Use the approved [Pixel prototype](pixel-workflow-prototype.html) as behavioral prior art and the [Paseo and Wayfinder research](paseo-completion-and-wayfinder-map-discovery-research.md) for integration scenarios. The repository has no existing app test suite.

## Out of Scope

- Offline Capture sync, stored voice recordings, and operation while the personal PC is asleep.
- Public access, multiple users, Proxmox deployment, and CI/CD for the first experiment.
- Inline tracker previews in Threads and changes to Wayfinder's tracker configuration or decision workflow.
- Automatic AI task starts, automatic Initiative creation, and publication of implementation tickets before user approval.

## Further Notes

- Use the personal workflow effort as the first dogfood case. Keep the map and this Spec reachable from its source Capture. If the user chooses to implement it, start a linked Initiative and keep its implementation tickets separate from the planning tickets. After time away, try finding the exploration and implementation from short cues. Record where the user looks first, when they switch Library sections, and whether the links help.
- The [Wayfinder map](map.md) records the decisions behind this Spec. The approved prototype settles navigation and review behavior, and the later [Initiative decision](issues/13-decide-when-an-initiative-needs-a-spec.md) settles when approval of a Spec is required.
