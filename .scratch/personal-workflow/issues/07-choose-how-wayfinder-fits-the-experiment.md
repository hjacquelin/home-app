# Choose how Wayfinder fits the experiment

Type: grilling
Status: resolved
Blocked by: 06

## Question

Given the setup chosen in [Choose how to keep revisit history and run AI tasks](06-choose-how-to-keep-revisit-history-and-run-ai-tasks.md), how should the experiment connect a Capture to its Wayfinder map, then link the resulting spec and implementation tickets when the user starts a Project? Decide which records live in the existing tracker, how the user reaches them from the workflow, and whether any part of this handoff needs custom tooling. Use the dogfood path from [Decide what the experiment should learn from use](04-decide-what-to-learn-from-use.md).

## Comments

- The user wants Wayfinder to keep using its current tracker configuration. The map and spec should be reachable from the Capture's Thread before the user chooses to start an Initiative. When the Initiative starts, its Thread can link back to those records where they already live.
- The user chose Initiative as the name for the app concept previously called Project. Paseo project keeps its existing meaning.
- The user proposed an app action that opens an agent in the Initiative Topic's Paseo workspace and runs the to-tickets skill with the linked spec. Whether the Thread should show document previews is open until the user can see the experience.

## Answer

- Keep Wayfinder on the existing Home tracker for the dogfood run. Add named links to the Wayfinder map and the spec, once it exists, in the source Capture's Thread so the exploration can be reopened before an Initiative starts.
- Starting an Initiative is an explicit user choice. Its Thread links to the source Capture, map, and approved spec. The spec can stay where it was written, and any existing tickets can be linked where they live. New implementation tickets go to the configured tracker for the repo chosen for the Initiative, Home by default. Keep the implementation ticket set separate from the Wayfinder decision tickets.
- Add **Draft implementation tickets** to Initiatives with a linked spec. Reuse **Run with AI** to start a Paseo session in the Initiative Topic's workspace and explicitly invoke the Matt Pocock `to-tickets` skill with the spec reference. For a new, unconfigured repo, the user first completes the interactive `setup-matt-pocock-skills` flow. Home can use its existing configuration.
- Review the proposed breakdown in Paseo. After the user approves it, the agent publishes the tickets to the configured tracker and reports where to find them. Keep the session and report reachable from the Initiative's Thread.
- Start with named links on the Pixel. During the dogfood run, try returning to the exploration through Captures and to implementation through Initiatives. Use that experience to decide whether inline previews or more navigation links would help.

See [Decide when an Initiative needs a Spec](13-decide-when-an-initiative-needs-a-spec.md) for the Initiative start and ticket-drafting rules.
