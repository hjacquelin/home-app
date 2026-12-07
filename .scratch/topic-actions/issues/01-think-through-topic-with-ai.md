# 01: Think through a Topic with AI

## What to build

Launch AI thinking from an unarchived Topic using its whole Thread, and return there to continue the conversation and find accepted results.

Blocked by: None (can start immediately)
Status: resolved

## Acceptance criteria

- [x] The action appears on unarchived Topics with zero, one, or multiple Captures and is removed from Capture menus. Archived Topics cannot launch new sessions.
- [x] New sessions receive the whole Thread without a preselected Capture. The user can explicitly include other eligible Topics.
- [x] Accepted plans and tasks appear in the launching Thread. Existing conversations remain accessible and resumable from their Topic.
- [x] Verify the launch, context, and accepted output through the existing AI thinking browser workflow.

## Answer

Verified Topic launch, whole-Thread context, explicit Topic selection, accepted plans and tasks, and reopening imported Capture conversations in the Thinking, Topic, and legacy browser tests and the Thinking server suite. Verified on integration commit `21d6888`.
