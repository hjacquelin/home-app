# Launch AI thinking, Wayfinder, and Initiatives from Topics

Status: ready-for-agent

## Problem Statement

When I return to a Topic, I want to work with the thoughts, reflections, and work I have collected in its Thread. Home puts **Think it through with AI**, **Explore with Wayfinder**, and **Start an Initiative** on individual Captures. I have to select a Capture to get started, even when my question spans the whole Thread or the Topic has no Captures.

## Solution

Put all three actions on the Topic. The whole Thread supplies the starting context. When thinking with AI, I can also include other Topics. Accepted plans and tasks and any Wayfinder map links appear as items in the launching Thread. An Initiative gets its own Topic and links back to the Topic it started from.

## User Stories

1. As a Home user, I want to find all three actions on a Topic, so that I can start work from the Thread I am reading.
2. As a Home user, I want the same actions on a Topic with a single Capture, so that the workflow stays consistent as the Thread grows.
3. As a Home user, I want all three actions on an Initiative’s Topic with zero Captures, so that I can work with the material already there.
4. As a Home user, I want to restore an Archived Topic before launching new work from it, so that launching work follows the Topic’s archive state.
5. As a Home user, I want AI thinking to start from the whole Thread, so that earlier thoughts and later Reflections can inform the conversation together.
6. As a Home user, I want to choose additional Topics for AI thinking, so that I can discuss questions spanning several Threads.
7. As a Home user, I want accepted AI plans and tasks to appear in the launching Thread, so that I know where to return for the results.
8. As a Home user, I want Wayfinder to start from the whole Thread, so that the exploration takes into account the work and thinking already there.
9. As a Home user, I want a Wayfinder map link in the launching Thread, so that I can reopen the map and its tickets.
10. As a Home user, I want to return to existing AI conversations and Wayfinder explorations from their Topics, so that I can pick up existing work after the change.
11. As a Home user, I want to enter a name, summary, and optional Spec reference when starting an Initiative, so that I choose the work to pursue.
12. As a Home user, I want a new Initiative to open in its own Topic, so that it has a Thread for its work.
13. As a Home user, I want to follow links between an Initiative and its originating Topic in either direction, so that I can return to the background or reopen the work.
14. As a Home user, I want to start several Initiatives from one Topic, so that each body of work can develop separately.
15. As a Home user with existing Initiatives, I want their origin links to open the corresponding Topics, so that I can still navigate between my work and its background after the change.

## Implementation Decisions

- Expose the three launch actions only on unarchived Topics. Enforce Topic eligibility at the launch boundary. Keep Capture-specific actions on their existing surfaces.
- Scope new launches to the Topic and use its full Thread, with no default Capture selection. AI thinking also receives the Threads of any other Topics the user explicitly includes. Wayfinder seeds its interview from the launching Thread.
- Keep the existing AI proposal and acceptance flow. Write accepted plans and tasks into the launching Thread. Record any resulting Wayfinder map link in that Thread and keep the existing map and ticket reopening behavior.
- Keep existing AI conversations, Wayfinder explorations, and outputs associated with their Topics and accessible after the change. Preserve in-progress work and its session continuity.
- Keep manual Initiative naming, summary, and optional Spec reference. Use the originating Thread as background through the origin link. Create a separate Topic for each Initiative and open it after creation.
- Store the Initiative origin as a Topic relationship that allows multiple Initiatives per originating Topic. Resolve existing Capture origins through their containing Topics. Preserve Initiative identities and bidirectional navigation, including when several Capture origins resolve to the same Topic.
- Continue to preserve separately owned Initiatives when an originating Topic is permanently deleted. Clear the origin relationship when its Topic no longer exists.

## Testing Decisions

- Use the existing browser workflows for AI thinking, Wayfinder, and Initiative creation as the primary verification seam. Assert visible actions, their effects on Threads and navigation, and the context handed to Paseo through the existing test fixture.
- Exercise a Thread with multiple Captures and a Reflection, a one-Capture Topic, an Initiative’s Topic with zero Captures, and an Archived Topic. Verify that new launches use the whole Thread, the extra AI context option still works, and results appear in the launching Thread.
- Verify that existing AI conversations and Wayfinder explorations can still be reopened from their Topic, and that multiple Initiatives can be created and reopened from the same origin.
- Use a focused migration test with existing Initiative records from different Captures in one Topic. Verify that both Initiatives survive with their original identities and resolve to the same originating Topic. Follow the existing workflow store and Initiative test patterns.

## Out of Scope

- Changes to Capture creation, Reflection or Takeaway ownership, and unrelated Capture actions.
- Changes to the Wayfinder tracker format, Initiative Spec approval, or ticket-drafting isolation.

## Further Notes

The existing archive and permanent-deletion rules continue to govern in-progress work and Paseo workspace cleanup.
