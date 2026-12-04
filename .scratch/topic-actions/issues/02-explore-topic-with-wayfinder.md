# 02: Explore a Topic with Wayfinder

## What to build

Launch Wayfinder from an unarchived Topic using its whole Thread, then reopen the exploration and its results from that Topic.

Blocked by: None (can start immediately)
Status: resolved

## Acceptance criteria

- [x] The action appears on unarchived Topics with zero, one, or multiple Captures and is removed from Capture menus. Archived Topics cannot launch new explorations.
- [x] New explorations start with the whole Thread without a preselected Capture.
- [x] Any resulting map is linked in the launching Thread. Existing explorations, maps, and tickets remain accessible and in-progress explorations can continue.
- [x] Verify launch, context, and map and ticket reopening through existing Wayfinder verification seams, using the browser workflow for the user-facing path.

## Answer

Verified Topic launch with whole-Thread context, map and ticket reopening, and reopening imported Capture explorations in the Wayfinder browser and server suites. Verified on integration commit `21d6888`.
