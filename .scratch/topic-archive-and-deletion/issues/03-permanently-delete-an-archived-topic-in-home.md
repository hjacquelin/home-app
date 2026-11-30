# 03: Permanently delete an Archived Topic in Home

**What to build:** Let users confirm permanent deletion from an Archived Topic when its work is finished. Remove the material Home owns for that Topic and preserve separately owned work.

**Blocked by:** 01 — Archive and restore a Topic

**Status:** resolved

Parent spec: [Archive, restore, and permanently delete a Topic](../spec.md)

- [x] Delete permanently is available only on an Archived Topic, requires explicit confirmation in the UI, and explains what will be removed.
- [x] If existing work prevents deletion, Home explains the blocker. The Home API enforces archived state and eligibility, including concurrent state changes or run completion.
- [x] Deletion removes the Topic, its owned Thread records and reports, and live references to removed material. Existing links stop exposing the deleted material.
- [x] An Initiative whose source Capture is deleted survives with the source link removed. Deleting the Initiative's own Topic removes the Initiative, while its source Capture survives if it belongs to a surviving Topic.
- [x] Reports owned by surviving Topics retain their saved content, including copied context.
- [x] Until ticket 04 lands, Home explains and blocks deletion for Topics that require Paseo archival, keeping the workspace references available for cleanup.
- [x] Browser tests cover confirmation and the resulting views. Home API tests cover deletion guards, removed material, Initiative links, and separately owned reports.

## Comments

Implemented in d4eb1a0 and verified on integration commit 94dca04. Confirmed deletion, in-progress work guards, and surviving Initiative and report ownership.
