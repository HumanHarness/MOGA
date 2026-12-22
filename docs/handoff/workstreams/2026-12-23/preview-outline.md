# Handoff: preview and canvas agreement while playing (`fix/preview-hover-outline-playing`)

State at 03:05 JST, 2026-12-23. Base `feature/wgpu`. Draft PR https://github.com/HumanHarness/MOGA/pull/2445. This line was started by the user directly, outside the dispatcher's queue.

Fixes four places where the Studio preview and canvas disagree:

- the hover outline stayed at the old place while playing;
- a camera drag started right after another began from the camera before the first;
- a rows refresh overtaken by a newer one was reported done early, so a timing draft was dropped over old rows;
- an element dragged again before the timeline rows were reread was refused as "was changed since". `studio/features/own-writes.ts` now sends a window's edits in order and names its own commits, and the server compares only other writers' changes.

**Head:** `9ca2c7bd080fdaf10cc5e4be19bcba7f72fc61be`, pushed with the hook.

**Checks:** the full `pnpm check` passed on the head. `test/events.test.ts` and `test/extension-panel.test.ts` failed in the first run and passed when the check reran them. Passed on earlier commits of this branch: the browser gesture tests (6/6), a native macOS window run (6/6), and TLC for held, frame-gesture, camera-gesture and timeline-held.

**Owner:** nobody works on it now. The previous author has stopped and no longer follows its CI.

**Still to do, in order:**

1. Before/after pictures taken during playback, light and dark. Steps and the capture script: https://github.com/HumanHarness/MOGA/pull/2445#issuecomment-7961987586. Publishing them needs a Wrangler login or `CLOUDFLARE_API_TOKEN` on the machine that does it. The `evidence` check fails until they are in.
2. Finish the Design review line in the PR body and mark the PR ready.
3. Green CI, then a review by someone other than the author, then acceptance.
4. Merge through the queue.

**Pitfalls:**

- `386445ad7` was pushed with `--no-verify`; the PR must say so.
- Two tests in `test/extension-panel.test.ts` fail on the Mac used here when macOS reports file changes late (a plain `fs.watch` script waited over 15 s; the tests allow 10 s).
- A paused or scrubbed picture does not show the outline fix; take it while playing.
- The browser gesture tests need the engine wasm built first.
- Not checked natively: wheel scrubbing, and a one-frame flicker when a shape is released.
- Found, not fixed: Space over a preview that was never clicked does not play. From reading the code only, untested: a file edited outside MOGA after its last recorded commit may make the first drag be refused.
