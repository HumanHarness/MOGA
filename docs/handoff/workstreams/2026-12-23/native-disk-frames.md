# Handoff: native preview frames on disk (#2386) and exact `<Html>` frames (`split/html`)

Target branch: `feature/wgpu`. Issue: https://github.com/HumanHarness/MOGA/issues/2385. Merge #2386 before `split/html`.

## 1. `fix/2385-cache`, draft https://github.com/HumanHarness/MOGA/pull/2386

**Goal.** Frames the native preview has drawn go to disk when they no longer fit in GPU memory, and come back ahead of the playhead, so a long or heavy composition is not redrawn on each play. The bar for merging: no worse than the base in any phase, and clearly better in at least one.

**State.** Pushed at `0491cc09f404834af542859c419744a403c9c6cd`, with trunk `b4c898dec` merged in. The full pre-push check passed; `test/render-media.test.ts` and `test/media-want.test.ts` failed at first and passed when the check ran them again. It now conflicts with trunk in `studio/ext/moga-native/src/stage.rs`, since https://github.com/HumanHarness/MOGA/pull/2415 was merged.

**It missed the bar and must not be merged as it is.** Six full rounds, three ways in turn, base `4c2d0b6da`, a synthetic player test. Skipped frames of 240, median (range), heavy picture:

| Heavy picture          | Base       | Write while playing (this PR)       | Write when the GPU is free (test code only) |
| ---------------------- | ---------- | ----------------------------------- | ------------------------------------------- |
| First play             | 43 (32–55) | 50 (45–57), worse in 5 of 6         | 60 (38–67), worse in 5                      |
| Second, at once        | 32 (19–40) | 18 (10–57), better in 4, worse in 2 | 42 (36–47), worse in 6                      |
| Third                  | 25 (18–47) | 8 (0–21), better in 6               | 39 (30–57)                                  |
| First after reopening  | 21 (18–26) | 2 (0–6), better in 6                | 25 (14–31)                                  |
| Second after reopening | 32 (17–46) | 0 (0–14), better in 6               | 23 (9–40)                                   |

CPU and GPU time per frame, p95 in ms, base → this PR: first play 38.0 → 38.3; second 37.4 → 42.1 (worse in 6 of 6); third 37.8 → 18.2; after reopening 34.7 → 16.0, then 34.8 → 14.8.

It fails on two points: the first play skips about 7 frames more, and the second play's p95 is worse. For a light picture the medians are 0–4 for all three, with single runs of 49 and 12 for this PR against 11 at most for the base. Another process used a full core throughout, so only the differences count.

**What is verified.** With trunk `898bc4cf0` merged in, 43 native preview tests passed and 3 manual ones were skipped. One engine library test, `an_export_encodes_on_the_gpu…`, failed when run alone on a Linux machine and passed in the full check of `0491cc09f`; the cause is unknown. The models in `formal/frame-disk` gave the expected result in 30 of 30 configurations. With the writer blocked, an export of 30 frames does not wait, its pictures are unchanged and memory stays within the limit. A bake is reported only once its file is written.

**Not verified.** Studio's real path over HTTP, and the Windows case where compressing one page frame took about 47 ms.

**What is left, in order.**

1. Keep the gain of the third play and after reopening, and remove the extra cost of the first and second play, or get the owner's word that this trade is acceptable. "Write when the GPU is free" was tried and is worse; it was throwaway code and is not on the branch.
2. Compare again on an idle Apple Silicon Mac, through Studio's real path, against the newest `feature/wgpu`.
3. Independent review, CI, merge.
4. Later: GPU timing, and choosing every frame's source by total cost. Today's choice covers simple frames only and does not see GPU time.

**Traps.**

- A read's reservation must stay inside the cache's own limit (7/8 of the budget). Otherwise making room evicts frames of the same window, and a paused view redraws forever.
- A paused view short of memory must sleep until memory is returned or the budget grows. Do not add polling.
- Up to 4 page frames wait for the writer; past that, or without memory, a frame is drawn and not kept. `kept` in the export log means handed to the writer, not confirmed on disk.
- Without `ffmpeg` on PATH, 22 engine tests fail for that reason alone.

## 2. `split/html`: exact `<Html>` frames, stacked on #2386, not accepted

**Goal.** The native preview keeps a whole frame with `<Html>` pages only when every page answered for exactly that frame, input and file version. Late or failing pages neither stop playback nor get saved as final. This is F1, F2, F7 and part of F24 in `docs/decisions/frame-supply.md`.

**State.** Pushed at `3aa35310df50636f7f52f5b0c127be7abbcaf9c7`, draft https://github.com/HumanHarness/MOGA/pull/2478, based on `fix/2385-cache`. The full pre-push check passed, but **CI's `cef` job fails** (15 passed, 1 failed): `the_page_server_hands_back_a_page_at_its_frame`, `engine/tests/outside_cef.rs:440`. The cause has not been looked into, nor whether it fails every time. Nobody has reviewed it.

**What is verified.** At `e06b857e3`, before the last fix: 53 native preview tests pass, 3 skipped, `pages::tests` included; 365 engine tests pass and 3 fail on the author's Mac. All 3 concern fonts, and the checkout there had no front-end dependencies, which probably explains them; the same tests passed on Linux before the last trunk merge. On an earlier commit, several copies of one page shared one browser: a four-card export opened 1 instead of 92 and took 55 ms a frame instead of 172 (one run each).

**What is left, in order.**

1. Run the real CEF tests again at this head. They last ran on an earlier commit.
2. Tests that fail first, for `pages.rs`: a failed page beside good ones, a late picture, retry limits, memory returned when a page leaves.
3. After stopping, look on disk before filling a frame again. Not written.
4. A page whose folder hash is not ready within 500 ms is drawn but not kept until the next load. Adding the hash later is not written.
5. In `moga-gpu --pages`, a request asks once and then waits. A late picture can be lost, and a texture never drawn can be sent back, which may flash empty.
6. Run `pages::tests` in CI, extend the Sequence model, add a seeded random test, update the docs, and measure.
7. Not started: F14 (the renderer's version in frame names) and the rest of F24 (the export check, dropping frames when a page is seen using the network).

**Traps.**

- `shim.js` changed, so every page frame already on disk is drawn again once.
- **Combining this branch with https://github.com/HumanHarness/MOGA/pull/2475.** Here `engine/src/outside/shim.js` draws the frame number in the green channel of the marker cells; red holds the number of the request, which only CEF sends. #2475 reads red in `painted()` in `runtime/page-document.ts` (line 517 at `781054983`). Change `row[i]!` to `row[i + 1]!` there and leave the alpha check (`row[i + 3]`) as it is. Git reports a conflict in `runtime/engine-pages.ts`, where #2475's side is right for the old paint check, but it does not point at `page-document.ts`. Without that change every `<Html>` layer drawn this way on the web fails. `test/web-small-page.test.ts` and `test/web-engine-draw.test.ts` should catch it. This comes from reading the code and a trial merge; it was not run.
- `split/disk` reverts commits that this branch applies again. Merge; do not rebase.

## 3. Measuring

The method, patches, scripts and data are in https://github.com/HumanHarness/MOGA/issues/2385#issuecomment-7972028227. The runs against the base were allowed to start at a load of up to 5.5, earlier runs only up to 3, so absolute numbers of the two sets cannot be compared.

A release-build test plays an 8 s, 30 fps, 3840×2160 composition (240 frames) through the native stage with a 1 GiB memory budget: 16 blurred cards (heavy) or 4 (light). It draws off screen, ticks at 60 Hz and waits for the GPU after each draw. Alternate the ways in each round on a 10-core, 32 GB Apple Silicon Mac, and check that nothing else is busy.

Reading a frame back costs about 5 ms of upload on the main thread and 4 ms of GPU time; redrawing a heavy one costs about 25 ms of GPU time. Writing costs under 0.1 ms on the main thread, plus GPU copying and 8–11 ms of background compression. The GPU figure is submit-to-done, so it includes waiting.
