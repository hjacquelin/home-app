# 09: Start a linked Initiative and approve its Spec

**What to build:** Turn a Capture into a separate Initiative when ready and decide when its Spec is ready for ticket drafting.

**Blocked by:** 03 Own and close tasks in a Thread

**Status:** resolved

- [x] Create an Initiative only on request. Enforce one per source Capture across retries and show the existing link after creation. Link back from the Initiative creation event to the source Capture and from related Thread events to exploration when available.
- [x] Use the shared Topic and Thread layout for Initiatives. Show separate Capture and Initiative entries in Library with original Capture text and Initiative summary previews. Keep the source Reflection and Takeaway history reachable from the Initiative through its Capture link.
- [x] Support individual tasks with or without a Spec for software and real-world Initiatives. Allow linking the Spec during creation or later and show any Spec linked at creation in the creation event.
- [x] Show Link a Spec when absent, Approve Spec for a linked draft, and Draft implementation tickets after approval. Exercise the gate and bidirectional navigation with Playwright and verify the one-Initiative rule with isolated SQLite.

[Source spec](../../personal-workflow/spec.md)

## Comments

### Integration verification

Initiative links, uniqueness and Spec gate verified. Creation of separate Paseo projects deferred.
