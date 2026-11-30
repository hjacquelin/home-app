# 01: Save and reopen a Capture on Pixel

**What to build:** Save a thought as it occurs and find its original wording after reopening Home.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [ ] Serve the React/Vite PWA and same-origin API from Fastify on Node.js 24 LTS on the personal PC, with configurable host-local SQLite storage. Verify access from the Pixel through private Tailscale Serve HTTPS under the intended tailnet policy.
- [ ] Install Home in Chrome on the Pixel. Launch directly into a blank Capture and type or use Gboard dictation in the same field. Save a fragment without a title, category, or task into one inbox.
- [ ] Confirm only after the save commits and open the saved Topic with the original text. A failed save keeps the text available for retry. The saved Topic offers Home and a new Capture.
- [ ] Reopen Home and find the Capture under Library using its original text as the preview. Exercise save and reopen with Playwright and persistence with Vitest, Fastify injection, and isolated SQLite. Verify the selected test tooling versions work with targeted Vitest and Fallow mutation checks for domain rules.
- [ ] Record deliberate Topic revisits as activity so later features can distinguish time away from ordinary navigation.

[Source spec](../../personal-workflow/spec.md)

## Comments

### Integration verification

Chrome Capture, retry, and Library passed. Physical Pixel installation, Gboard, and tailnet pending.

The user will run the physical Pixel checks after the private HTTPS deployment spec is implemented.

### Pixel acceptance

The user confirmed Home installed and saved a Capture on the Pixel. Private HTTPS deployment tickets 03 and 04 record Wi-Fi and cellular acceptance at `https://app.home`, including reopening the Capture in Library with its original wording. This deployment supersedes Tailscale Serve. Gboard dictation is the remaining device check without explicit confirmation.

The user subsequently confirmed that Gboard dictation worked on the Pixel.
