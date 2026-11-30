# Find a personal workflow worth trying

Labels: wayfinder:map

## Destination

A concrete plan for a small everyday experiment that tests frictionless capture, optional AI-assisted clarification, a home for picking things back up, and a way to learn from what gets captured and what happens afterward.

## Notes

- Use one inbox for a brain dump across life domains, including thoughts that are hard to name. Capture should feel complete on its own, with no required title, category, or follow-up.
- Make it easy to start working through an entry when the user chooses. Preserve room to add a reflection even when the entry never becomes a task or Initiative.
- The home should make it easy to return to chosen work after time away and keep past captures available.
- Learn from both usage and content. Look for recurring themes and friction, let the user choose which entries AI reviews, and leave room for their account of what happened.
- Consult grilling and domain-modeling for live decisions. Consider existing devices and Matt Pocock skills where they fit the selected workflow.

## Decisions so far

- [Define what makes capture feel effortless](issues/01-define-low-friction-capture.md) — Save typed or spoken fragments from the phone into one inbox and confirm they landed.
- [Choose how to revisit a capture](issues/02-choose-how-to-revisit-a-capture.md) — Reopen a capture to reflect or think it through with AI, with approval for linked work and a manual start for AI tasks.
- [Define what the home should show on return](issues/03-define-the-home-view.md) — Put AI results awaiting review first and unfinished tasks next, with one active shortcut and a shared browsing area.
- [Decide what the experiment should learn from use](issues/04-decide-what-to-learn-from-use.md) — Send one phone reminder after a week away, let the user judge what to adjust and record it in a Reflection, and test finding linked exploration and implementation.
- [Choose the phone capture setup](issues/05-choose-the-phone-capture-setup.md) — Save typed or Gboard-dictated text directly from a Pixel home-screen entry into one inbox, with visible save confirmation.
- [Choose how to keep revisit history and run AI tasks](issues/06-choose-how-to-keep-revisit-history-and-run-ai-tasks.md) — Give each Topic a reusable Paseo workspace and keep linked sessions and final reports accessible in the app.
- [Choose how Wayfinder fits the experiment](issues/07-choose-how-wayfinder-fits-the-experiment.md) — Link tracker records from Threads and start ticket drafting from an Initiative in Paseo.
- [Compare app storage options](issues/09-compare-app-storage-options.md) — SQLite fits the single-user, same-host experiment. The comparison covers when files or PostgreSQL would be preferable.
- [Compare web app stacks](issues/10-compare-web-app-stacks.md) — Fastify gives the app direct control of server startup and shutdown. React Router and SvelteKit provide integrated routing and forms.
- [Choose the technical stack for the experiment](issues/08-choose-the-technical-stack.md) — Use a React/Vite PWA with Fastify and SQLite on the personal PC over Tailscale Serve, with Vitest, Fallow, and Playwright.

- [Prototype the Pixel Capture, Home, and Thread flows](issues/11-prototype-pixel-capture-home-and-thread.md) — Open the saved Capture, use Focus and Library on Home, share a Topic layout, and allow one Initiative per Capture.

- [Research Paseo completion and Wayfinder map discovery](issues/12-research-paseo-completion-and-wayfinder-map-discovery.md) — Require an explicit run-correlated report or map reference and save it once against the source record.

- [Decide when an Initiative needs a Spec](issues/13-decide-when-an-initiative-needs-a-spec.md) — Start Initiatives by choice, with an approved Spec required for AI drafting of implementation tickets.

## Not yet specified

## Out of scope

- Building, deploying, or running the experiment is follow-on work. This map ends with a plan the user can try.
