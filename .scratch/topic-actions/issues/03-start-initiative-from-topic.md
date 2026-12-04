# 03: Start an Initiative from a Topic

## What to build

Start separate Initiatives from a Topic and follow links between each Initiative and its originating Topic.

Blocked by: None (can start immediately)
Status: ready-for-agent

## Acceptance criteria

- [ ] The action appears on unarchived Topics with zero, one, or multiple Captures and is removed from Capture menus. Archived Topics cannot start new Initiatives.
- [ ] The form keeps the name, summary, and optional Spec reference. Home opens the new Initiative’s Topic and provides links in both directions. The originating Thread supplies the background.
- [ ] One Topic can start multiple Initiatives. Existing Initiative identities and links survive migration from Capture origins to the containing Topics, including several Initiatives that resolve to the same Topic.
- [ ] Permanent deletion of the originating Topic clears the relationship and preserves separately owned Initiatives.
- [ ] Verify creation and navigation through the existing browser workflow and cover multiple legacy Capture origins with a focused migration test.
