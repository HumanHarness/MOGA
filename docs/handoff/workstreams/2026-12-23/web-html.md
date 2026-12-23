# Handoff: web `<Html>` layers (#2475, for #2430 and #2423)

Target branch: `feature/wgpu`. https://github.com/HumanHarness/MOGA/pull/2418 (the web preview keeps its baked frames, part of #2389) is merged and live on UAT.

## Each page draws itself (`feat/web-html-self-draw`)

**Goal.** On the web, each `<Html>` page draws itself in a frame of its own and hands the finished picture to the engine, for the preview, stills, looks, covers and exports. A page that is slow to start is kept open until it draws. Issues: https://github.com/HumanHarness/MOGA/issues/2430 and https://github.com/HumanHarness/MOGA/issues/2423.

**This has to be merged before the web version is released.**

**State.** Pushed at `ff755d7f37b6a77338afb7f0484d10e41e53d263`, draft https://github.com/HumanHarness/MOGA/pull/2475. The full pre-push check passed with nothing skipped: 3,878 tests, 0 failures. **Do not merge that head:** CI showed that it stops the desktop preview from loading. The fix, `781054983`, waits for its checks and push. Nobody has reviewed it independently yet.

**Where the code is.** `runtime/engine-pages.ts` (opens pages, asks for frames), `runtime/page-document.ts` (what runs beside the page and draws it), `runtime/page-files.ts` (reads the files a page names), `runtime/engine-serve.ts` and `runtime/engine-page-frames.ts` (hand frames to the engine, keep them), `web/src/engine-draw.ts` (stills and exports). Behaviour for authors: `docs/web-page-capture.md`, "What a page can use".

**What is verified.** - 12 pages, old build against new, in a real Chromium tab: stills, covers and exported films. 11 are identical in every pixel, among them a page with a video, a three.js page and two converted from 0.x projects. The twelfth is intended: a `<canvas>` placed away from the page's corner was missing and is now drawn.

- Export time: no clear difference (4 s at 1080p, software drawing, three runs each).
- One version of each page for a whole export, also when it leaves the film, its files change and it comes back (`test/page-self-draw.test.ts`).
- A missing module or script fails the export and names the file. A missing picture or style sheet is drawn without, and the preview, stills, looks and exports name it every time. The desktop's export fails for those too; this was measured with a CEF build (`engine/tests/outside_cef.rs`).

**What is left, in order.**

1. Look at an ordinary `<Html>` page in the full Studio's preview, at rest and playing. So far this has been tested through the drawer and stand-ins, not in the built Studio.
2. Merge trunk: #2418's content is in the branch, its merge commit is not.
3. Independent review, green CI including the `cef` job, then merge.
4. Mention in the release notes: ordinary HTML layers show in the web preview; web storage is not available to a page; files on the web must allow CORS; missing files are named.

**Traps.**

- `runtime/` and `core/` are served to the desktop's preview unbundled, so nothing the stage loads may name a package in a static import. `test/page-files.test.ts` checks this. The full local check does not catch it otherwise; CI's `engine-compare` jobs do.
- Do not edit `engine/src/outside/shim.js`. Its hash is part of kept frame names, and the desktop shares it.
- If the browser's picture of the same page can change, raise `DRAWN` in `runtime/engine-page-frames.ts` and the `web-preview-v2:` prefix in `runtime/engine-serve.ts`. Otherwise old frames are shown.
- Frames of a page with a missing file are not kept, on purpose: a kept frame would show no warning next time. A cover says it only when it is first drawn.
- A file that a page asks for by a computed address while it runs is read at that moment, so it is not pinned to the start of the export.
- Tests load the drawer through `test/page-drawer.ts`; it is several modules now, so stripping types from one file does not work.
- New source files must be listed in `design/axioms.json`; then run `pnpm design`.
- `ops/render.ts` is at its limit of 800 lines.
- `test/web-small-page.test.ts` reads film frames with ffmpeg on purpose. A `<video>` can say `seeked` before the new frame can be drawn: 11 of 120 readings of correct films gave another frame.

## Follow-ups from the last review of #2418

State on the #2430 branch comes from its author's reading of the code.

| Follow-up                                                                                                                                                                                                                                                                                                                                                                               | On the #2430 branch                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **A slow page dragged back and forth may not draw that frame.** `captureDocument` in `runtime/engine-pages.ts`. A page of about 500 ms a frame, moved from frame 3 to 4 and back before 3 is drawn, drew frame 3 again 40 times and never handed it over; another frame clears it. Before saying that a page did not present, check that the drawing that ended belongs to this request | Open for pages that declare `canvas-v1`; not tried with the new way of drawing                   |
| **A page can be read again in the middle of an export while it stays on screen**, so one export can show two versions of it                                                                                                                                                                                                                                                             | Solved, with a test. Files a page fetches from a computed address are the exception              |
| **`web/src/pages-host.ts` does not pass `folder` to the export's drawer.** A file changed and changed back within a few milliseconds could keep a frame under the wrong name                                                                                                                                                                                                            | `fixed: true` is passed instead. Check whether keeping frames still needs `folder`. Low priority |
| **No test guards the pinning of an export alone** (`!target` in `runtime/engine-serve.ts`). Leave out `sleep(0)` when the gap is 0, and add "changed and changed back" and "two folders"                                                                                                                                                                                                | The drawing side is tested. `!target`, and that `pages-host.ts` passes `fixed`, are not          |
| **The slow page test records `runs` but does not assert it**                                                                                                                                                                                                                                                                                                                            | Open                                                                                             |

Not checked: Safari, a hardware GPU, and a page changed itself (not a neighbouring file) during an export in a real tab.
