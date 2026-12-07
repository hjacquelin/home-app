# Read AI thinking reports in the Topic Thread

Status: resolved

## Problem Statement

When I revisit a Topic, its AI thinking reports appear above the Thread. If I added a Reflection while the AI was working, I have to piece together which came first. The three actions for starting work also sit outside the + Add menu I use to contribute to the Topic.

## Solution

Move **Think it through with AI**, **Start an Initiative**, and **Explore with Wayfinder** into the Topic’s floating **+ Add** menu. When I start thinking with AI, give the run a place in the Thread immediately. Show the full returned report in that place, let me act on proposals there, and carry completed reports into later thinking runs.

## User Stories

1. As a Topic owner, I want to find all three actions alongside the existing + Add choices, so that I can choose my next step in one place.
2. As a Topic owner, I want Think it through with AI to open the existing context picker, so that I can choose additional Topics before starting the run.
3. As a Topic owner, I want to see a thinking entry as soon as I start the run, so that I know it is underway.
4. As a Topic owner, I want a Reflection I add during a run to keep its place after the run entry, so that the Thread reflects the order in which I acted.
5. As a reader, I want the full response in the entry where thinking started, so that I can read it alongside the surrounding discussion.
6. As a reader, I want to see a failed run’s status in its original place, so that I can tell what happened when no report arrived.
7. As a returning reader, I want earlier runs to appear at their original start times, so that older Topics read the same way as new ones.
8. As a Topic owner, I want to approve a proposed task or plan from its report, so that I can decide while reading the proposal.
9. As a returning reader, I want the original report and a link to the approved task or plan, so that I can trace the decision and open the resulting work.
10. As a Topic owner, I want subsequent thinking runs to receive earlier completed reports, so that I can build on what the AI already returned.
11. As a Topic owner, I want that context to identify which proposals I approved, so that the AI can distinguish suggestions from commitments.

## Implementation Decisions

- Move the three launch controls into + Add on eligible Topics, including Topics with zero Captures. Preserve their existing launch flows and Archived Topic restrictions. Opening the context picker creates no run or Thread item.
- Represent each thinking run once in the Thread, ordered by its original start time. Update that entry as the run progresses. Use the same rule for historical runs, page reloads, and runs that finish in a different order than they started.
- Render the full user-facing response inline and preserve existing Paseo conversation links. Remove the separate above-Thread presentation of the same run.
- Keep an unapproved proposal within its report. Approval creates the existing task or plan as a separate Thread item and replaces the approval control with a link to it. Approving an AI-owned task still requires a separate user action to run it.
- Include completed reports from the Threads selected for a later thinking run. Identify them as AI output and convey the current approval state of any proposal.
- Legacy thinking runs persisted no start time, so none can be recovered for them. Keep them undated through the migration and group them at the head of the Thread under “Earlier runs · start time unknown” in their recorded order, while dated entries stay chronological. Never invent a timestamp.

## Testing Decisions

- Use the existing Playwright end-to-end tests with the Paseo fixture. Assert what the user sees, where links take them, and what context reaches the next run. The existing Topic thinking, Initiative, and Wayfinder scenarios exercise these boundaries.
- Launch each action through + Add. Check that the context picker opens before a thinking run starts and that Archived Topics retain their launch restrictions.
- Start thinking, add a Reflection, and deliver a response. Check the full text, order, and single occurrence of the report in the Thread before and after reload. Cover a failed run and a Topic with a previously recorded run.
- Exercise both task and plan approval. Follow the resulting link, verify the original report remains readable, and verify that approval alone never launches an AI task.
- Inspect the next launch’s context with a pending proposal and again after approval. Verify that completed report text is available as AI output and the proposal’s disposition matches the user’s action.

## Out of Scope

Redesigning AI task execution reports or their review queue, changing the Wayfinder interview, and changing the creation or ownership of Initiatives.

## Further Notes

An Initiative started from + Add still gets its own Topic linked to the originating Topic. The new placement changes where the user starts that workflow.
