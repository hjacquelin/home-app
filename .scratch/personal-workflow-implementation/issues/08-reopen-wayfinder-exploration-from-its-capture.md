# 08: Reopen Wayfinder exploration from its Capture

**What to build:** Start exploration from a Capture and later reopen its map and child tickets on Pixel.

**Blocked by:** 06 Recover AI work after a disconnect

**Status:** resolved

- [x] Associate an app-started Wayfinder run with the source Capture and configured tracker checkout. Require an explicit run-correlated map reference or no-map result.
- [x] Verify the map's tracker-relative location, identity, and existence in that checkout. Save the named link once, at the relevant Thread event, and let Home open tracker Markdown and child tickets. Offer explicit relinking when a reference is unavailable.
- [x] In a disposable checkout with a similarly titled map, restart around result delivery and verify the link resolves to the map created by that run. Cover no-map, missing references, and out-of-checkout references.

[Source spec](../../personal-workflow/spec.md)

## Comments

### Integration verification

Disposable tracker and Chrome passed. Live Wayfinder and paired Pixel pending.

The user confirmed on the Pixel that they could link an existing Wayfinder map to its source Capture, open a child ticket, and open the existing Spec. The remaining live check is to start a fresh Wayfinder exploration from Home and verify that Home automatically links the map created by that run.

### Live smoke test and fix

The live run from the **Second test** Capture created the intended map and published a valid result with the exact tracker path. Home rejected the map because it used `Label: wayfinder:map`. The tracker reader now accepts both singular and plural, and the launch prompt specifies the canonical `Labels:` spelling. The regression test failed before the fix and passed afterward. Replaying the original result with a copy of the live SQLite database added exactly one map link and served the intended map without launching another session. Live confirmation after restarting Home is pending.

The user confirmed automatic linking worked in the live app after the fix.
