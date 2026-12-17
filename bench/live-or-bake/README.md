# Live or bake: measured on the Mac mini

> **Recorded, no longer runnable as a whole.** The scripts that drove the WebKit capture helper (moga-capture) were removed with it when the engine took over baking (#1501), and the DOM stage's own bake was removed on 2026-12-17 (docs/decisions/studio.md#baked-frames): the scripts that play the stage's baked seconds no longer find them. The numbers below stay as measured; they are the record MOG2 (ops/preview-rgba.ts) was chosen on.

All five runs play live within budget in the desktop stage. In 100 of 100 seconds, the p95 frame time was at most 19 ms, against the light limit of 20 ms (0.6 × 33.3 ms at 30 fps). The design's rule "bake only the heavy seconds" would bake nothing here. Today these films bake 12.6 GiB of lossless frames. Reading one baked frame costs about 18 ms at 1080p and 73 ms at 4K before it reaches the screen. Most of that is zstd and the row restore in the server's one thread, and HTTP carries about a fifth. The 3-frame trial in the bake helper and the `profile` operation both overstate the live cost 4–46×, so neither can classify a second with the live thresholds.

Apple M2 Pro (10 cores, 32 GB), macOS 27.2.1, Node 26.15.0, NSH 0.9.0, 2560 × 1440 display at 1x. The stage's animation frames came every 14 ms. Branch base: `feature/live-or-bake` at e3a3d6d4. Footage: the Jellyfish clip of [compression.md](../preview-frames/compression.md), and the scenario documents of [scenarios.mjs](../preview-frames/scenarios.mjs) unedited (edit 0). Heavy commands ran through `heavy` (niced, one of two machine slots). The 1-minute load was 1–3 during the live runs and 4–10 during the off-screen runs, from other work on this shared machine.

## A. Live frame time per second (frame preview and baking off)

Each class uses the p95 frame time of its second over two recorded passes, after one warm-up pass. Light is at most 0.6 B, edge is 0.6–1 B and heavy is above B, where B = 1000 / fps = 33.3 ms.

| Run (bake scale)       | Seconds | Light | Edge | Heavy | p95 per second, median / max (ms) | Frames drawn per pass | Late video frames / 600 | Full bake today (MiB) | Heavy seconds only (MiB) |
| ---------------------- | ------: | ----: | ---: | ----: | --------------------------------: | --------------------: | ----------------------: | --------------------: | -----------------------: |
| 4k-three-clips (0.5)   |      10 |    10 |    0 |     0 |                            9 / 10 |             300 / 300 |                      13 |                1102.7 |                        0 |
| 4k-three-clips (1)     |      10 |    10 |    0 |     0 |                            9 / 19 |             300 / 300 |                      13 |                4065.6 |                        0 |
| 1080-grid (1)          |      10 |    10 |    0 |     0 |                           10 / 12 |           299.5 / 300 |                       2 |                1089.6 |                        0 |
| code-nested-camera (1) |      10 |    10 |    0 |     0 |                            8 / 10 |             300 / 300 |                       2 |                 472.8 |                        0 |
| long-groups (1)        |      60 |    60 |    0 |     0 |                            3 / 10 |           1800 / 1800 |               12 / 3600 |                6166.1 |                        0 |

Variants of the rule save the same: heavy plus a one-second gap between heavy stretches is 0 MiB. Heavy plus edge is also 0 MiB. The full bake is the bytes of every second's lossless frames, with frame preview on at the run's scale, fast motion and a 16 GiB budget. The bake times were 20.7, 109.6, 23.5, 13.7 and 132.9 s. Both passes gave the same class in 99 of 100 seconds. Single frames reached 49 ms (1080-grid) and 35 ms (4k-three-clips at 1). The run 4k-three-clips (1) used the largest window this display allows (2560 × 1440; the WebView was 2207 × 1361). Studio would bake that window at 0.75: no screen here shows a 4K film whole.

**What a frame time is.** The stage is the Studio's own page: `runtime/stage.html` with `runtime/host.ts`, in NSH's macOS WKWebView, in a visible window. It is driven with the Studio's messages (`load` with `motion: fast`, `bakeScale`, then `play` from 0). The Studio's sidebars and UI are not drawn around it. For each frame the clock draws, the time starts at that animation frame. It ends when a task posted from the frame runs, after its style, layout and paint. If the frame held the thread past the next display frame, that wait less one display frame counts instead. WKWebView reports time in whole milliseconds. GPU compositing after the commit is not included. Video layers that showed an older decoded frame are counted as late. They are 0.3–2.2 % of frames, all in the second where a clip starts.

### `profile` against the live stage

Each second was profiled whole (`from s to s + 1`, every frame), as the MCP operation runs.

| Run                    | profile p95 / live p95 per second, median [min–max] | Seconds profile calls slow |
| ---------------------- | --------------------------------------------------: | -------------------------: |
| 4k-three-clips (0.5)   |                                    13.4 [8.5–359.2] |                    10 / 10 |
| 4k-three-clips (1)     |                                    13.4 [5.2–389.1] |                    10 / 10 |
| 1080-grid (1)          |                                      7.8 [6.3–10.6] |                    10 / 10 |
| code-nested-camera (1) |                                       4.3 [3.4–4.9] |                    10 / 10 |
| long-groups (1)        |                                     16.5 [4.5–61.0] |                    44 / 60 |

The ratio is not stable across scenarios or seconds, so `profile` cannot be scaled into the live classes. Its `screenMs` waits for each frame's ffmpeg stills (`renderFrameIndex`) and then two animation frames in headless Chromium. On the light code scene its median is 32.6 ms, which is the 30 fps budget. Its seconds of 3.1–3.2 s are still extractions. As written, `profile` reports `slow.seconds` for nearly every second of a 30 fps film. Separately, `profile` overflows its stack on any composition with a nested composition (code-nested-camera). `typesOf` in `ops/registry/profile.ts` recurses through `nested`, which each nested composition shares with its parent. That run used the same timing taken outside the operation (marked `replica`).

### Can 3 trial frames in the bake helper predict the class?

The bake helper (moga-capture, one view) painted each second's first, middle and last frame, then the whole second, then the three again. The time per frame runs 36–90 ms at 1080p and 90–400 ms at 4K, with spikes of about 240 ms and of 1–5 s. That is the snapshot readback of a full picture plus still extraction, not drawing. It is 13.5× the live p95 at the median, and 2.5–466× across runs and seconds.

- With the live thresholds, the trial classed 0 of 100 seconds right. It called 56 heavy and 44 edge, all light live.
- Scaled by the median ratio (13.5), it called 90 light, 5 edge and 5 heavy. That scale was fitted on these same seconds, and no second here is heavy live. This data cannot show whether the trial finds a heavy second.

So the trial needs its own calibration per backend and size, or the classes must come from the live stage (`frame-owed.ts` timing extended to playback), as the design's first source says.

## B. Showing one baked lossless frame

The frames are real bakes: second 6 of 4k-three-clips at scale 0.5 (1920 × 1080) and 1 (3840 × 2160), and second 4 of 1080-grid (1920 × 1080). There were 30 frames each, all row-predicted (MUP1). The Node steps follow `readFrame` with the file in the page cache; a cold SSD read needs root to purge, so it was not measured. The page steps follow `runtime/preview-frames.ts` in NSH's WebView. Medians, ms:

| Step                                   | 1080p footage | 1080p grid |  4K footage |
| -------------------------------------- | ------------: | ---------: | ----------: |
| File (MiB)                             |          3.08 |       3.64 |       11.63 |
| Open, stat, read                       |          0.58 |       0.71 |        2.14 |
| SHA-256                                |          1.28 |       1.50 |        4.77 |
| zstd decompress                        |          6.65 |       6.50 |       28.79 |
| Restore rows (p95)                     |    2.12 (4.9) | 2.09 (9.8) | 9.77 (39.9) |
| Rest of the server request             |           2.1 |        2.4 |         9.7 |
| Fetch until headers (= the four above) |            12 |         13 |          49 |
| HTTP body into the page                |             4 |          4 |          15 |
| `new ImageData` (no copy)              |             0 |          0 |           0 |
| `putImageData`                         |             1 |          1 |           3 |
| Rendering after it                     |           0–1 |        0–1 |         0–1 |
| **Sum**                                |      **≈ 18** |   **≈ 18** |    **≈ 73** |
| Page → app → page message              |             0 |          0 |           0 |

Shares of the 1080p sum: zstd 37 %, HTTP 22 %, restore 12 %, the rest of the server request 11 %, SHA-256 7 %, `putImageData` 6 %, and file read 3 %. At 4K: zstd 39 %, HTTP 20 %, restore 13 %, the rest of the request 13 %, SHA-256 6 %, `putImageData` 4 %, and read 3 %. The earlier 32 ms scrub (bench/preview-frames) adds about 14 ms beyond this sum. That fits waiting for the stage's next animation frame (14 ms apart here) and the driver. It was not split further.

Throughput, frames a second:

| Path                                                     |         1080p footage |         4K footage |
| -------------------------------------------------------- | --------------------: | -----------------: |
| From memory, one `putImageData` per animation frame      |        72 (2 ms each) |     72 (4 ms each) |
| HTTP from disk in the page, 1 / 2 / 4 / 8 at a time      |   58 / 93 / 140 / 144 |  15 / 22 / 27 / 35 |
| HTTP from server memory, 1 / 2 / 4 / 8 at a time         | 215 / 283 / 331 / 382 |  67 / 84 / 88 / 90 |
| Node `readFrame`, one thread, 1 / 2 / 4 / 8 at a time    |  87 / 129 / 170 / 205 |  20 / 28 / 28 / 48 |
| Node `readFrame`, 1 / 2 / 4 / 8 worker threads           |  86 / 172 / 322 / 560 | 21 / 43 / 81 / 137 |
| Metal texture upload, ms (replace / blit / no-copy blit) |    0.43 / 0.46 / 0.32 | 2.77 / 1.17 / 0.85 |

The 1080p grid matches 1080p footage within 10 %. Its numbers are in [read-split.json](read-split.json).

**The bottleneck is decoding in the server's one thread.** SHA-256 and the row restore run in Node's main thread, and zstd runs on the libuv pool. So one thread tops out at 48 4K frames a second however many reads are in flight, while worker threads scale nearly linearly (137 at 8). The stage asks for 2 frames at a time, which gives 22 4K frames a second from disk, below 30 fps. That explains why 4K baked whole mostly played live in bench/preview-frames. HTTP alone carries 84–90 4K frames a second, and the page paints a frame from memory in 2–4 ms. A Metal upload of the same RGBA takes 0.3–0.5 ms at 1080p and 0.9–2.8 ms at 4K, against 5 and 18 ms for HTTP plus `putImageData`.

## Reproduce

```sh
mkdir -p out/bench   # put Jellyfish_1080_10s_5MB.mp4 here (compression.md gives the URL and SHA-256)
heavy node bench/live-or-bake/live.mjs --runs 4k-three-clips@0.5,1080-grid@1,code-nested-camera@1,long-groups@1 > bench/live-or-bake/live-1920.json
heavy node bench/live-or-bake/live.mjs --window 2560x1440 --runs 4k-three-clips@1 > bench/live-or-bake/live-2560.json
heavy node bench/live-or-bake/headless.mjs            # writes headless-<run>.json
UV_THREADPOOL_SIZE=8 heavy node bench/live-or-bake/read-split.mjs > bench/live-or-bake/read-split.json
node bench/live-or-bake/report.mjs                    # summary.json: per second, live, profile, trial, bytes
```

The live and read-split scripts open a visible NSH window. Raw data: [live-1920.json](live-1920.json) and [live-2560.json](live-2560.json) give every frame drawn, as `[frame, ms to done, ms of script, ms to the next animation frame, late video layers]`. The `headless-*.json` files hold the profile, trial, whole-second capture and baked bytes per second. [read-split.json](read-split.json) and [summary.json](summary.json) are also here.

## C. A film that drops frames: the sample's promo, with PR 1054's pace rule

The promo drops frames live in 2 of its 95 seconds: seconds 6 and 89, in both passes and at both motion-blur levels. The depth-of-field push in 44–49 s is not one of them. On this machine, every one of its frames was drawn at full rate. The stage's new "pace" message (PR 1054, `runtime/frame-pace.ts`) can't tell these seconds apart. With the rule in `studio/features/pace-book.ts` (heavy when the p95 gap exceeds 1.5 × 1000 / fps), all 95 seconds come out heavy. The reason is the display: the stage's animation frames come 13.9 ms apart here. A 60 fps film therefore shows some frames after two of them, and the p95 gap is 28–32 ms in every second that plays in time. That is above the rule's 25 ms. Baking only the seconds that drop frames would take 15.5 MiB, against 592 MiB for the whole film as it bakes today. The pace rule would bake all 592 MiB.

The film is `examples/sample` › `moga-promo`: 1920 × 1080, 60 fps, 94.3 s. A camera with `aperture: 5` and `motionBlur: 120` travels through every scene, so depth of field and motion blur are on all film long. It played in the same stage as A, with the same messages and nothing baked. It loaded at preview scale 1 in a 1920 × 1080 window, which shows the film at its size, so the bake scale is already 1. The theme was the film's light one. Motion was `fast` (the Studio's default on macOS) and `full`. Each motion level got one warm-up pass and two recorded passes. The rule was fed both passes in order, as the Studio would hear them. Raw data: [live-promo.json](live-promo.json), with each pass's frames and its `pace` messages; [promo-disk-fast.json](promo-disk-fast.json) and [promo-disk-full.json](promo-disk-full.json); and the `promo` part of [summary.json](summary.json).

| Second          | Motion | Frame time p95 (ms), pass 1 / 2 | `pace` p95 (ms), pass 1 / 2 | Frames drawn / 60, pass 1 / 2 | Classes (B = 16.7 ms) | PR 1054 rule |
| --------------- | ------ | ------------------------------: | --------------------------: | ----------------------------: | --------------------- | ------------ |
| 6               | fast   |                         32 / 28 |                     45 / 44 |                       46 / 46 | heavy                 | heavy        |
| 6               | full   |                         33 / 27 |                     46 / 41 |                       46 / 46 | heavy                 | heavy        |
| 7               | fast   |                         11 / 11 |                     30 / 30 |                       58 / 57 | edge                  | heavy        |
| 89              | fast   |                         19 / 18 |                     33 / 32 |                       51 / 51 | heavy                 | heavy        |
| 89              | full   |                         18 / 18 |                     32 / 33 |                       52 / 51 | heavy                 | heavy        |
| 44–49           | both   |                            2–10 |                       28–32 |                         59–60 | light                 | heavy        |
| the other 86–87 | both   |                            2–11 |                       28–32 |                         57–60 | light                 | heavy        |

- **Both passes agree.** Seconds 6 and 89 dropped frames in both passes and at both motion levels: 46 and 51–52 of 60 drawn. Every other second drew 57–60. In the three classes, seconds 6 and 89 are heavy at both motion levels, second 7 is edge at `fast`, and every other second is light.
- **`pace` and the frame time differ.** `pace` times the gap between frames painted, so it can't be shorter than the display's frame interval. Here a second that plays in time reads 28–32 ms. A second that drops frames reads about one display frame (14 ms) above the frame time: 41–46 against 27–33 ms in second 6, and 32–33 against 18–19 ms in second 89. The stage sent a `pace` for every second of every pass (95 / 95).
- **Depth of field is light here.** Seconds 44–49 drew 59–60 of 60 frames, with p95 frame times of 2–10 ms at both motion levels. WebKit on the Mac most likely draws the CSS lens blur on its compositor, off the page's thread; I did not confirm that separately. The iPad's 0.1–3.9 s frames don't occur on this machine, so this film has no depth-of-field second to catch here.
- **What would separate them.** A threshold one display frame above the budget (B + 13.9 = 30.6 ms) still calls 4–14 seconds heavy, because the gaps are quantized and read in whole milliseconds. Twice the budget (33.3 ms) finds second 6 but misses 89. The frames the clock skipped are what separate the two seconds cleanly. That is 60 minus the frames drawn, which is 14 and 8–9 in the seconds that drop and at most 3 elsewhere. A per-second count of skipped frames, or a threshold that takes the display's own interval into account, would make the rule hold on this display.

**Timed in film frames instead.** If each gap is counted in the film's own frames rather than in ms, the display's refresh drops out. A gap is how far the film's frame number moved between two painted frames: 1 when on time, 2 when one frame was skipped. Times 1000 / fps, the same rule (p95 > 1.5 budgets, so a p95 gap of 2 frames or more) gives:

| Motion | Pass 1 heavy                                       | Pass 2 heavy                   | p95 gap in every other second |
| ------ | -------------------------------------------------- | ------------------------------ | ----------------------------- |
| `fast` | 6 (3 frames, 14 skipped), 89 (2 frames, 9 skipped) | 6, 7 (2 frames, 3 skipped), 89 | 1 frame                       |
| `full` | 6 (3 frames, 14 skipped), 89 (2 frames, 8 skipped) | 6, 89                          | 1 frame                       |

That finds exactly the seconds that drop frames: 6 and 89, plus 7 once at `fast`, which the rule then keeps heavy until two light passes. Baking them takes 15.5–17.2 MiB.

**PR 1054 now counts skipped frames, and the stage agrees with my count.** Commit ca0f714a on PR 1054's branch turns heavy on the frames the film's clock skipped (more than a tenth of them, `HEAVY_SKIPS` in `studio/features/pace-book.ts`) rather than on the gaps in ms. I merged it in and replayed the promo the same way ([live-promo-skips.json](live-promo-skips.json)). The stage's `pace` now carries `skipped`, and for every second of every pass it equals 60 minus the frames I saw drawn.

| Motion | Pass 1 skipped (second: skipped / 60) | Pass 2 skipped                          | Heavy by the new rule | Disk of those (MiB) |
| ------ | ------------------------------------- | --------------------------------------- | --------------------- | ------------------: |
| `fast` | 6: 13, 89: 8; at most 2 elsewhere     | 6: 13, 89: 9; at most 2 elsewhere       | 6, 89                 |                15.5 |
| `full` | 6: 14, 89: 9; at most 2 elsewhere     | 6: 14, 7: 3, 89: 9; at most 3 elsewhere | 6, 89                 |                15.5 |

- At both motion levels the rule finds exactly seconds 6 and 89. Second 7 skipped 3 of 60 once, which is under the tenth. The depth-of-field push (44–49 s) skipped 0 frames in every pass.
- The `full` row is a second run on a quieter machine (the 1-minute load was 1.4–3.2). The first `full` run is kept in [live-promo-skips-full-disturbed.json](live-promo-skips-full-disturbed.json). Its second pass drew only 5532 frames, and from 55 s on it skipped frames in seconds that every other pass played clean (up to 17 in second 55, 85 and 87). Something else on the machine was most likely competing for it. On that pass the rule turned seconds 55, 85 and 87 heavy (117 MiB to bake), as it should for frames that really were dropped.

| Disk (MiB)                                           | `fast` | `full` |
| ---------------------------------------------------- | -----: | -----: |
| The whole film, as frame preview bakes it today      |  592.0 |  623.3 |
| Only the seconds PR 1054's rule calls heavy (all 95) |  592.0 |  623.3 |
| Only the seconds that drop frames (6, 89)            |   15.5 |   15.5 |
| Those plus the edge second (7)                       |   17.2 |   15.5 |

Each second baked on its own, at scale 1 with frame preview on. The whole film took 89.8 s to bake at `fast` and 209.1 s at `full`. A second takes 0.8–52.8 MiB; second 89 takes 13.7 MiB, and second 6 takes 1.8 MiB because most of its frames repeat earlier ones. Because I set the scale to 1 in the first place, step 3's re-run at preview scale 1 wasn't needed.

```sh
heavy node bench/live-or-bake/live.mjs --runs moga-promo@1,moga-promo@1-full > bench/live-or-bake/live-promo.json
heavy node bench/live-or-bake/promo-disk.mjs --motion fast > bench/live-or-bake/promo-disk-fast.json
heavy node bench/live-or-bake/promo-disk.mjs --motion full > bench/live-or-bake/promo-disk-full.json
node bench/live-or-bake/report.mjs
```

## D. Decoding baked frames on worker threads (PR 1076)

PR 1076 (`claude/project-thread-jtj1ww`, commit c8ace309) decodes baked frames on up to 8 worker threads in the stage server (`ops/frame-decode.ts`, used by `ops/preview-rgba.ts` readFrame). The stage now keeps 6 reads in flight instead of 2, and while playing it starts only reads that can arrive before their frame is due. With PR 1076, 4K reads through the stage's route go from 34 frames/s to 64 at 8 reads at once, and 1080p from about 160 to 235. A 4K film fully baked now plays from its baked frames (297–298 of 300 shown). Before, the stage painted it live (0–1 of 300).

Method: I merged PR 1076 into this branch. Outside `bench/`, this branch now matches PR 1076 exactly. For "before", a second checkout of this branch was taken just before the merge (c7faf293, PR 1054 merged, no PR 1076). The same bench ran on both, alternating before / after, two rounds each. Each run started once the 1-minute load was under 5 (it was 2.9–4.8 at the starts; the 5-minute load was 6.6–9.4, from other work on the machine).

**Reads through the stage server.** This is the HTTP part of B: the WebView fetches `/baked/rgba/<id>` from disk n at a time and makes each into ImageData. Frames per second, round 1 / round 2 ([read-1076-before-1.json](read-1076-before-1.json), -2, [read-1076-after-1.json](read-1076-after-1.json), -2):

| Frames                       | Reads at once | Before PR 1076 | After PR 1076 |
| ---------------------------- | ------------: | -------------: | ------------: |
| 4K (4k-three-clips @ 1)      |             1 |    15.1 / 15.1 |   15.0 / 14.9 |
|                              |             2 |    20.7 / 21.0 |   27.2 / 27.8 |
|                              |             6 |    33.7 / 30.5 |   61.6 / 60.6 |
|                              |             8 |    34.6 / 34.4 |   65.7 / 63.4 |
| 1080p (4k-three-clips @ 0.5) |             1 |    60.0 / 59.0 |   57.9 / 54.2 |
|                              |             2 |   103.1 / 93.4 | 109.3 / 107.3 |
|                              |             6 |  163.9 / 163.5 | 235.1 / 228.2 |
|                              |             8 |  155.1 / 150.3 | 241.6 / 239.0 |
| 1080p grid (1080-grid @ 1)   |             6 |  159.1 / 161.9 | 228.3 / 226.5 |
|                              |             8 |  155.0 / 156.1 | 232.6 / 235.3 |

- At the stage's new 6 reads at once, 4K reads reach 61 frames/s. That is 2.8 times the 22 frames/s of B (2 reads at once, one thread), and twice a 30 fps film's rate. They still fall short of a 60 fps 4K film. 1080p at 6 reads at once reaches 228–235.
- One read at a time is unchanged (about 15 for 4K, 55–60 for 1080p). A single frame still decodes on one thread, so it takes as long as before. The gain comes from reads in flight together now decoding at the same time.
- The same bytes from memory over the same server reach about 91 (4K) and 400 (1080p) frames/s. Those numbers are unchanged, so for 4K the remaining limit is the transfer into the WebView and ImageData, not the decode.

**A 4K film played from its bake.** `live.mjs --baked` bakes the whole film first, as the Studio bakes it (frame preview, scale 1, fast motion blur). It then hands the stage the bake the way the Studio does (`baked` with each second's key, then `frame-parts`) and plays the film twice in the stage. For each frame it notes whether the stage showed it from a baked picture (its `canvas.baked` was showing). Film: 4k-three-clips, 30 fps, 10 s, in a 2560 × 1440 window ([baked-play-before.json](baked-play-before.json), [baked-play-after.json](baked-play-after.json)):

| Bake          | Pass | Before: drawn / 300, shown baked | After: drawn / 300, shown baked |
| ------------- | ---: | -------------------------------: | ------------------------------: |
| 4K (@ 1)      |    1 |                           300, 0 |                        300, 298 |
| 4K (@ 1)      |    2 |                           300, 1 |                        300, 297 |
| 1080p (@ 0.5) |    1 |                         299, 298 |                        299, 299 |
| 1080p (@ 0.5) |    2 |                         300, 298 |                        300, 300 |

- No second skipped frames either way: every second drew 29–30 of 30. Before PR 1076, the stage did not keep up with the 4K bake. It fell back to painting each frame live, and this film plays live in time (it is light in A), so nothing was skipped. The stage's own `pace` confirms this: before, it timed 29–30 live frames in each of the 10 seconds; after, it timed none, because every frame came from the bake.
- After PR 1076, the frames not shown baked are the first 2–3 of the film, read as play starts.
- Why 0 of 300 before, rather than some? Most likely: with 2 reads at once at 21 frames/s, each read was late for its frame, so the next frame was always late too. PR 1076's "start only reads that arrive in time" breaks that chain. I did not trace it further.

The 1-minute load at each start is in the runs' order: read before 3.0 / 2.9, after 4.6 / 4.6, baked play before 4.8, after 4.4.

```sh
UV_THREADPOOL_SIZE=8 heavy node bench/live-or-bake/read-split.mjs > read-1076-after-1.json
heavy node bench/live-or-bake/live.mjs --baked --window 2560x1440 --runs 4k-three-clips@1,4k-three-clips@0.5 --passes 2 > baked-play-after.json
```

## E. Baked frames straight to a GPU texture: wgpu, no browser (PR 1087)

`moga-baked` (engine bin, branch `claude/live-or-bake-wgpu-bench`, PR 1087, commit b6ce5528) reads the same baked frames, decodes them on N worker threads, uploads each with `write_texture` and draws it in a window at the film's rate (Metal, no vsync, Apple M2 Pro). It starts a read only when it can arrive in time, as the stage does. Inputs are the whole-film bakes from `bake-inputs.mjs` (4k-three-clips, 30 fps, 300 frames, 1080p and 4K). Each configuration ran twice, each run starting once the 1-minute load was under 5 (it was 2.0–4.8). Raw data: [wgpu-baked.json](wgpu-baked.json).

**Only the first loop counts.** Every run used `--loops 2`, and in every run the second loop showed nothing. The worker threads end when they reach the end of the list (`take()` returns `None`), so after the first loop no frame is read again. Shown is therefore at most 300 of 600. The figures below are the first loop: shown out of 300. The timings are of the frames shown, so they are all from the first loop. I did not change the engine code.

| Frames | Film fps | Threads | Shown / 300, run 1 / 2 | Read ms (median / p95) | Decode ms | Upload ms |    GPU ms | Between frames shown, ms (median / p95) |
| ------ | -------: | ------: | ---------------------: | ---------------------: | --------: | --------: | --------: | --------------------------------------: |
| 1080p  |       30 |       4 |              300 / 298 |              0.3 / 0.5 |   18 / 21 | 1.0 / 1.1 | 1.3 / 1.4 |                             33.3 / 33.3 |
| 1080p  |       30 |       6 |              299 / 299 |              0.4 / 0.5 |   18 / 21 | 1.0 / 1.1 | 1.3 / 1.4 |                             33.3 / 33.3 |
| 1080p  |       30 |       8 |              299 / 299 |              0.3 / 0.5 |   18 / 22 | 0.9 / 1.1 | 1.3 / 1.4 |                             33.3 / 33.3 |
| 4K     |       30 |       4 |              299 / 299 |              1.2 / 3.0 |   70 / 83 | 3.7 / 4.1 | 2.6 / 2.7 |                             33.3 / 33.3 |
| 4K     |       30 |       6 |              299 / 299 |              1.2 / 2.1 |   71 / 82 | 3.7 / 4.0 | 2.6 / 2.7 |                             33.3 / 33.3 |
| 4K     |       30 |       8 |              299 / 299 |              1.2 / 2.2 |   71 / 87 | 3.7 / 4.1 | 2.6 / 2.7 |                             33.3 / 33.3 |
| 4K     |       60 |       8 |                    296 |              1.2 / 2.5 |  76 / 102 | 3.8 / 4.0 | 2.6 / 2.7 |                             16.7 / 16.7 |
| 4K     |      120 |       8 |                    195 |              2.0 / 4.2 |  86 / 107 | 3.5 / 4.1 | 2.6 / 3.9 |                              8.3 / 25.0 |

- **30 fps keeps up at every thread count**, at 1080p and 4K. 0–2 frames are missed per run; which frames they were is not reported.
- **4K at 60 fps keeps up with 8 threads** (296 of 300). The WebView path reached 61 frames/s at 6 reads from disk and 91 from memory (D), which is only just at 60 with nothing to spare. At 120 fps it shows 195 of 300, so about 78 frames a second. That is its ceiling here.
- **Getting a frame onto the GPU is cheap.** Upload plus drawing takes 3.7 + 2.6 ms for a 4K frame and 1.0 + 1.3 ms for 1080p, close to the Metal control in B (0.9–2.8 / 0.3–0.5 ms upload). In the WebView, 4K takes about 15 ms over HTTP plus 3 ms for putImageData.
- **Decoding is what is left, and it is slower here than in Node.** Rust's decode (checksum, zstd, row predictor) takes a median 71 ms for a 4K frame and 18 ms for 1080p. Node's single-frame parts in B add up to about 43 ms and 10 ms (SHA 4.8 + zstd 28.8 + restore 9.8 for 4K). Running several at once costs a little (4 threads 70 ms, 8 threads 71–76), so most of the gap is in the decode itself. Where it goes (the `sha2` and `zstd` crates' builds, the predictor loop) is not measured here. On decode alone, 8 threads at 71 ms come to about 110 4K frames/s, while 78 were shown at 120 fps. At Node's 43 ms that limit would be about 185.

```sh
cd engine && heavy cargo build --release --bin moga-baked
heavy engine/target/release/moga-baked --list out/bench/live-or-bake/baked-inputs/4k-three-clips@1/frames.txt --width 3840 --height 2160 --fps 30 --threads 8 --loops 2
```

### E, second round: the same frames decoded in Rust and in Node, and loops that work (43a7952)

The coordinator fixed `--loops` in 43a7952: workers now keep reading into the next pass. It also added per-step decode times (`decodeSteps`) and `--decode-only` (every listed frame decoded on one thread, no window). In this round, Rust and Node decode the very same files one after another on one thread, alternating, two rounds each. Node uses [decode-split.mjs](decode-split.mjs), which times `readFrame` as the stage server calls it (since PR 1076 that hands the decode to a worker thread) and, inline on its own thread, the same calls as `ops/frame-decode.ts` step by step. The two rounds agree to within 0.4 ms. All 600 frames are row-predicted (MUP1); files average 3.9 MB (1080p) and 14.2 MB (4K). Raw data: [wgpu-decode.json](wgpu-decode.json).

| Frames | Step (median ms)                        | Rust (`--decode-only`) | Node (inline) |
| ------ | --------------------------------------- | ---------------------: | ------------: |
| 1080p  | read the file                           |                    0.3 |           0.6 |
|        | checksum (SHA-256)                      |                   10.6 |           1.5 |
|        | zstd                                    |                    5.0 |           5.2 |
|        | undo the row predictor                  |                    0.2 |           2.5 |
|        | **decode in all**                       |               **15.7** |       **9.3** |
|        | Node `readFrame` (read + worker decode) |                        |          11.0 |
| 4K     | read the file                           |                    2.0 |           2.0 |
|        | checksum (SHA-256)                      |                   39.0 |           5.6 |
|        | zstd                                    |                   24.5 |          24.6 |
|        | undo the row predictor                  |                    0.8 |          12.0 |
|        | **decode in all**                       |               **63.4** |      **42.0** |
|        | Node `readFrame` (read + worker decode) |                        |          45.0 |

- **On the same frames, Rust is slower only because of its checksum.** SHA-256 takes 7 times as long in Rust as in Node (39 against 5.6 ms for a 4K frame). zstd is the same in both (24.5 ms), and Rust undoes the row predictor 15 times faster (0.8 against 12 ms). Node's SHA-256 comes from OpenSSL, which uses the CPU's SHA instructions. The Rust build looks like it does not use them, but I did not check how `sha2` (0.10.9, default features) is built here. With a checksum at Node's speed, a 4K frame would decode in Rust in about 31 ms, against 42 in Node.
- The cloud's x86 result (Rust 60 ms, Node 119 ms on one synthetic frame) and this one differ in the checksum and in the predictor. On this Mac, the predictor is where Node loses and the checksum is where Rust loses.

**The window bench with both passes** (4K, 8 threads, `--loops 2`, two runs each, 1-minute load 2.1–4.4):

| Film fps | Shown / 600, run 1 / 2 | Decode ms (median / p95) | checksum | zstd | unfilter | Upload | GPU | Between frames shown (median / p95) |
| -------: | ---------------------: | -----------------------: | -------: | ---: | -------: | -----: | --: | ----------------------------------: |
|       60 |              591 / 591 |                 76 / 101 |     45.5 | 31.4 |      1.4 |    3.7 | 2.6 |                         16.7 / 16.7 |
|      120 |              395 / 410 |                 85 / 103 |       49 |   35 |      1.4 |    3.6 | 2.6 |                      8.3 / 25 to 33 |

- At 60 fps, 9 of 600 frames are missed (1.5 %), so both passes keep up. At 120 fps, 395–410 of 600 are shown: about 79–82 frames a second, the same ceiling as the first round.
- With 8 decoding at once, each step takes longer than alone (checksum 45 against 39 ms, zstd 31 against 24.5). 8 threads at 76 ms come to about 105 frames/s of decode; 80 are shown.

### E, third round: SHA-256 with the Arm SHA instructions (23113b9)

23113b9 turns on `sha2`'s `asm` feature on aarch64, so the checksum uses the CPU's SHA-256 instructions, picked at run time. It built on macOS as is (7 s). Same inputs and method as the second round: two rounds each, alternating, 1-minute load 2.1–3.9. Raw data: [wgpu-decode-sha-asm.json](wgpu-decode-sha-asm.json).

| Frames | Step (median ms)   | Rust, second round | Rust, with `asm` | Node |
| ------ | ------------------ | -----------------: | ---------------: | ---: |
| 1080p  | checksum           |               10.6 |          **1.7** |  1.5 |
|        | zstd               |                5.0 |              5.1 |  5.2 |
|        | undo the predictor |                0.2 |              0.2 |  2.5 |
|        | decode in all      |               15.7 |          **7.0** |  9.3 |
| 4K     | checksum           |               39.0 |          **6.3** |  5.6 |
|        | zstd               |               24.5 |             24.5 | 24.5 |
|        | undo the predictor |                0.8 |              0.8 | 11.5 |
|        | decode in all      |               63.4 |         **31.7** | 41.8 |

Rust now decodes a frame in three quarters of Node's time (31.7 against 41.8 ms for 4K, 7.0 against 9.3 for 1080p). zstd is what is left: 77 % of a 4K decode.

**The window bench** (4K, 8 threads, `--loops 2`):

| Film fps | Shown / 600, run 1 / 2 | Decode (median / p95) | checksum / zstd / unfilter | Upload | GPU | Between frames shown (median / p95) |
| -------: | ---------------------: | --------------------: | -------------------------: | -----: | --: | ----------------------------------: |
|       60 |              592 / 593 |            36 / 41 ms |           6.7 / 28.4 / 1.0 |    3.8 | 2.4 |                         16.7 / 16.7 |
|      120 |              569 / 568 |            37 / 46 ms |           6.8 / 29.8 / 1.1 |    4.0 | 2.4 |                           8.3 / 8.4 |

- At 120 fps, 4K now shows 568–569 of 600: about 114 frames a second, against about 80 before the change. 8 threads at 37 ms come to about 215 frames a second of decode, so decoding is no longer the limit at 120 fps. The 31–32 missed frames are not broken down by step.
- At 60 fps, 7–8 of 600 are missed, as before.
- Against the WebView path (D): 4K from disk 61 frames/s at 6 reads, 91 from memory. wgpu with the hardware checksum shows 114 at 120 fps.

### E, fourth round: reused decode buffers and zstd contexts (PR 1095, aab35cc)

PR 1095 keeps each thread's zstd context and output buffer; `--fresh` makes new ones per frame, as before. It also says why a frame was missed. Alternating with and without `--fresh`, two rounds each, 1-minute load 2.4–4.6. Raw data: [wgpu-pr1095.json](wgpu-pr1095.json).

|                                      |         Kept (default) |   `--fresh` |
| ------------------------------------ | ---------------------: | ----------: |
| 1080p decode, one thread (median ms) |              6.9 / 6.9 |   7.0 / 7.0 |
| 4K decode, one thread                |            31.4 / 31.4 | 31.6 / 31.7 |
| 4K window, 60 fps: shown / 600       |              592 / 593 |   593 / 593 |
| 4K window, 120 fps: shown / 600      | 567 (and 7, see below) |   568 / 566 |

- Keeping the buffers and contexts makes no measurable difference here: 0.1–0.3 ms on a 31 ms decode.
- **Where the ~30 frames missed at 120 fps go:** almost all are decoded in time but passed over. At 120 fps, 24–29 of 600 were "decoded but passed", 6–9 "in flight" (still decoding when due) and 0–3 "not started". At 60 fps it was 3–4 / 4 / 0. Drawing a 4K frame takes 6.3–6.7 ms (p95 6.8–9.2) at 60 and 120 fps alike, against an 8.3 ms frame at 120 fps. So the misses at 120 fps come from presenting rather than decoding.
- **One run stalled.** In the first 120 fps run without `--fresh`, only 7 of 600 frames were shown, with 567 "not started": the reads stopped being started. In 9 more runs of the same command (4 with, 4 without `--fresh`, and the one in the table) it did not happen again: 565–574 shown. 1 in 10 runs is a read scheduler that can stop. It is in the JSON as the first `window-fps120` run.

## F. How a baked frame is packed: one setting at a time (hill climbing)

What it would gain to pack a baked frame another way, measured on real bakes. Every combination of row predictor (none / up, today's MUP1 / Paeth), compressor (zstd at levels −5…3, today 1; LZ4) and independent chunks per frame (1, today; 2, 4, 8) was encoded and decoded. Each chunk is predicted on its own, so the chunks decode on their own threads. The checksum was tried as SHA-256 (with the Arm instructions), BLAKE3, xxh3-64 and xxh3-128. Rust: a small crate, [codec/](codec/) (zstd, lz4_flex, blake3, xxhash-rust, sha2 with `asm`). Node: [codec-climb.mjs](codec-climb.mjs) (zlib's zstd, SHA-256 from OpenSSL; Node has no LZ4, BLAKE3 or xxh3 built in). Both ran on the same 20 frames of each film (every 15th of 300), and every variant was checked to give the exact pixels back. Films: 4k-three-clips at 4K and 1080p, and 1080-grid (1080p: four clips and an overlay). 1-minute load 1.2–4.0. Raw data: [codec-climb.json](codec-climb.json).

Measures per frame (medians): bytes; encode (predict and compress, one thread); decode on one thread (the CPU a frame costs); and latency, every chunk on its own thread (how soon one frame is back when threads are free, as on a jump or the start of play). These decodes write into a buffer and include the predictor. They come out higher than `moga-baked --decode-only` (for example 34 against 25 ms for 4K zstd with today's format); the sampled frames differ and `moga-baked` was not run on this sample.

**4K (3840 × 2160), Rust.** Every row differs from today's format in one setting:

| Variant                        |        MB | Encode ms | Decode ms | Latency ms | Change                                     |
| ------------------------------ | --------: | --------: | --------: | ---------: | ------------------------------------------ |
| **today: up, zstd 1, 1 chunk** | **14.32** |  **66.8** |  **34.1** |   **33.8** |                                            |
| zstd 2                         |     14.24 |     106.2 |      39.8 |       39.7 | 0.6 % smaller, 17 % slower: no             |
| zstd 3                         |     14.40 |     157.5 |      43.1 |       43.1 | no                                         |
| zstd −1                        |     22.25 |      61.0 |      27.3 |       27.5 | 55 % bigger: no                            |
| zstd −5                        |     24.08 |      46.0 |      24.9 |       24.7 | 68 % bigger: no                            |
| 8 chunks                       |     14.36 |      67.0 |      34.6 |    **6.4** | **5.3 × less latency, 0.3 % bigger: kept** |
| Paeth                          |     13.53 |     126.0 |      86.4 |       86.8 | 5.5 % smaller, 2.5 × slower: no            |
| no predictor                   |     20.27 |      59.2 |      25.7 |       25.7 | 42 % bigger: no                            |
| LZ4 (up)                       |     23.52 |      65.1 |      21.8 |       21.9 | 64 % bigger: no                            |
| LZ4, no predictor              |     25.92 |      39.9 |   **7.1** |        7.1 | 81 % bigger: no, but see below             |

Checksum of a 4K frame's payload (14 MB): SHA-256 6.25 ms, BLAKE3 7.52, **xxh3-64 / xxh3-128 0.40**. Node's SHA-256: 5.65.

**The climb.** It starts from today's format. Each step changes one setting and keeps the change only if it improves the frame's latency and the bytes grow by no more than 10 %:

1. zstd level: no level helps. Higher levels are slower for under 1 % fewer bytes, and lower levels cost 55–68 % more bytes. Level 1 stays.
2. Chunks: 8 chunks cut latency from 33.8 to 6.4 ms for 0.3 % more bytes. Kept. The CPU per frame stays the same (34.6 ms), so it does not raise playback throughput when all threads are busy; it helps where a frame is wanted alone (a jump, the start of play, scrub).
3. Predictor: Paeth saves 5.5 % of the bytes but decodes 2.5 times slower; no predictor costs 42 % more bytes. Up stays.
4. Compressor: LZ4 costs 64 % more bytes than zstd (with the predictor), or 81 % (without). Not kept. Without the predictor it decodes in 7.1 ms of CPU against 34.6, a quarter of the CPU, so it is the choice if disk is cheap and CPU is not.
5. Checksum: xxh3-128 instead of SHA-256 takes 0.4 ms instead of 6.25, 15 % of the CPU of a frame. Kept. It still finds a damaged or truncated file, but it is not a cryptographic hash: someone could make a file that passes on purpose. Its job here is to find damage, not tampering.
6. A second pass from the new point (up, zstd 1, 8 chunks, xxh3): no level or compressor improves it within the byte limit.

Result for a 4K frame: about 35 ms of CPU instead of 40 (−13 %); a frame back in about 6.8 ms instead of 40 when threads are free; 0.3 % more bytes. At 1080p (both films) the same steps win the same way. Latency goes from 7.5 to 1.6 ms (footage) and from 8.5 to 1.7 ms (grid). The checksum goes from 1.6–1.8 ms to 0.1. Every other change loses on the same terms.

| 1080p, Rust       | footage: MB / decode / latency | grid: MB / decode / latency |
| ----------------- | -----------------------------: | --------------------------: |
| today             |               3.87 / 7.5 / 7.5 |            3.81 / 8.6 / 8.5 |
| 8 chunks          |               3.90 / 7.5 / 1.6 |            3.83 / 8.7 / 1.7 |
| zstd 2            |               3.93 / 9.3 / 9.2 |          3.83 / 10.0 / 10.0 |
| zstd −1           |               6.50 / 5.0 / 5.0 |            5.92 / 7.0 / 7.0 |
| Paeth             |             3.64 / 20.4 / 20.4 |          3.48 / 21.5 / 21.6 |
| LZ4, no predictor |               6.65 / 1.6 / 1.6 |            6.92 / 1.7 / 1.7 |

**Node.** zstd itself costs the same in Node as in Rust (for example 4K today: 33.8 against 34.1 ms decode). Undoing the predictor in JavaScript is slow (about 12 ms for a 4K frame; Rust takes 0.8), and Paeth in JavaScript takes 195 ms. With 8 chunks on libuv's pool, Node's latency only falls from 34.6 to 14.8 ms (3.6 at 1080p), because the predictor is then undone on one thread. Node's level −1 rows read as level 3 (the same times as level 3), so they are left out.

**Ranked, for the frame format:**

1. xxh3-128 instead of SHA-256: −6 ms of CPU per 4K frame (−15 %), no byte change. In Node it needs a package (Node has none built in).
2. 8 independent chunks: one frame back 5× sooner when threads are free, +0.3 % bytes, same CPU. It changes the format.
3. (If disk is cheap) LZ4 without a predictor: a fifth of the CPU per frame, +81 % bytes.
   Kept as they are: zstd level 1 and the up predictor.

```sh
cd bench/live-or-bake/codec && CARGO_TARGET_DIR=../../../out/bench/live-or-bake/codec-target heavy cargo build --release
heavy out/bench/live-or-bake/codec-target/release/codec-climb --dir out/bench/live-or-bake/baked-inputs/4k-three-clips@1 --every 15
UV_THREADPOOL_SIZE=8 heavy node bench/live-or-bake/codec-climb.mjs out/bench/live-or-bake/baked-inputs/4k-three-clips@1 --every 15
```

## G. A film made to drop frames: the heavy-second rule checked against known heavy seconds

The promo's heavy seconds (depth of field, 0.1–3.9 s a frame) happen only on the iPad, so on a Mac the rule that finds heavy seconds had nothing to find. [heavy-ladder.mjs](heavy-ladder.mjs) is a film that raises one cost at a time, in 2-second steps, from nothing to far more than a frame allows. Every device then has a step where it starts dropping frames, and the load on either side of that step is known. It is 1920 × 1080, 60 fps, 36 s, and has three ladders:

- 0–12 s, motion blur: 0 / 25 / 50 / 100 / 200 / 400 small shapes swinging 800 px twice a second, each with its own motion blur.
- 12–24 s, large blur: 0 / 1 / 2 / 4 / 8 / 16 full-frame translucent layers whose blur changes every frame.
- 24–36 s, depth of field: 4 / 8 / 16 / 32 / 64 / 128 cards spread in depth while the camera's focus sweeps through them.

Each step has a caption ("motion 100"). Nothing in the film is random. `live.mjs --runs heavy-ladder@1,heavy-ladder@1-full` plays it in the stage. Two passes at each motion level, on the Mac mini (1-minute load 1.1). Raw data: [live-heavy-ladder.json](live-heavy-ladder.json).

| Seconds | Step        | Painted / 60, fast (pass 1, 2) |   full | Slowest frames, p95 ms |
| ------- | ----------- | -----------------------------: | -----: | ---------------------: |
| 0–1     | motion 0    |                         60, 60 | 60, 60 |                      3 |
| 2–3     | motion 25   |                          44–47 |  43–47 |                     14 |
| 4–5     | motion 50   |                          24–26 |  24–25 |                     40 |
| 6–7     | motion 100  |                          12–13 |  12–13 |                  90–95 |
| 8–9     | motion 200  |                            6–7 |    6–7 |                194–208 |
| 10–11   | motion 400  |                            2–3 |      3 |                394–419 |
| 12      | blur 0      |                          42–43 |  31–32 |                      — |
| 13–23   | blur 0…16   |                          58–60 |  58–60 |                    2–5 |
| 24–35   | depth 4…128 |                          58–60 |  59–60 |                    3–6 |

- **On this Mac only the motion ladder is heavy.** The time per frame grows in step with the number of shapes: about 1 ms per shape. The two passes agree to within a frame or two per second, and fast and full motion blur cost the same (every shape is small, and small layers get the multi-tap streak in both). Second 12 drops frames because the 400 shapes of the last step are taken down there. Even 16 full-frame blurred layers or 128 cards in depth of field do not drop frames here. The iPad's depth-of-field seconds are a cost this Mac's WebKit does not have.
- **Against this known truth, the skip rule misses the four heaviest seconds.** Seconds 2–12 drop more than 10 %. The rule (`record` from studio/features/pace-book.ts, both passes) marks 2–7 and 12 as heavy and misses 8–11. Those seconds painted 2–7 frames. `pacer` in runtime/frame-pace.ts reports a second only if it painted at least `MIN_FRAMES` = 10 frames, which is meant to leave out a second that was jumped into or paused. A second that plays at under 10 fps is therefore never reported, and it is the second that most needs to be baked. The fix belongs in product code, not here: count the frames the clock passed through (`frames + skipped >= MIN_FRAMES`) instead of the frames painted.
- **As load material:** the motion ladder gives a known, repeatable frame cost from 0 to about 400 ms, in 2-second steps. That makes it a stress film for any device, such as iPad QA, and an answer key for the rule. On a slower device the blur and depth ladders show where its own steps begin.

## H. MOG2, measured: eight chunks behind an XXH3-128 (PRs 1102, 1104)

This measures section F's winner as built: MOG2 = eight independently predicted zstd chunks with an XXH3-128 checksum. Node is PR 1104 (0b59682e, hash-wasm) and the engine is PR 1102 (3e09d36e, which reads both formats). The same films were baked twice: once with PR 1104's `encodeFrame` (MOG2) and once with feature/live-or-bake's (the format before: MUP1, SHA-256, one zstd frame). The two sets are the same size: 4K 14.25 against 14.21 MB a frame, 1080p 3.88 against 3.85. Raw data: [mog2.json](mog2.json); Node timing: [read-frame-time.mjs](read-frame-time.mjs).

| Medians, ms per frame (p95)                         |     1080p before |      1080p MOG2 |      4K before |          4K MOG2 |
| --------------------------------------------------- | ---------------: | --------------: | -------------: | ---------------: |
| Engine decode, one thread                           |    7.5–7.8 (8.5) |       5.9 (7.3) |    34.0 (36.8) |      28.2 (32.0) |
| — checksum                                          |              1.7 |             0.1 |            6.2 |              0.5 |
| — zstd / unfilter                                   |        5.0 / 0.7 |       5.0 / 0.7 |     24.2 / 3.5 |       24.3 / 3.3 |
| Engine decode, `--chunk-threads 8` (one frame back) |                — |   **1.6** (1.8) |              — |    **6.0** (6.6) |
| Node `readFrame`, worker                            | 10.9–12.2 (18.3) | 9.6–11.0 (11.2) |    45.3 (58.4) |      40.5 (43.6) |
| Node `readFrame`, inline                            |      10.7 (17.9) |      9.8 (11.0) | 45.2–47.5 (56) | 39.6–40.0 (43.0) |

Engine figures are 3 rounds alternating (rounds agree within 0.3 ms). Node figures are 3 rounds, one frame awaited at a time.

- **Engine:** the checksum drops from 6.2 to 0.5 ms (4K) and from 1.7 to 0.1 (1080p), so one-thread decode is 17 % (4K) and 21 % (1080p) faster. zstd and unfilter are unchanged. With 8 chunk threads, one frame is back in 6.0 ms (4K) and 1.6 ms (1080p) instead of 34 and 7.5, which matches section F's 6.4 and 1.6. Spreading the chunks costs some CPU in total (4K zstd summed over chunks 28.4 against 24.3), as expected from 8 threads starting at once.
- **Node:** about 11 % faster per frame at 4K (40 against 45 ms) and 10 % at 1080p, and the p95 is much tighter (43 against 56–58 ms at 4K). Whether the worker or inline decodes makes no difference to one frame at a time. Node still decodes chunks one after another on one thread, so it does not get the chunk latency the engine gets.
- **4K window, 8 threads, `--loops 2`:**

|                                                 |        before |          MOG2 |
| ----------------------------------------------- | ------------: | ------------: |
| 60 fps, shown / 600                             |      591, 592 |      593, 592 |
| 120 fps, quiet (load < 4), 3 rounds alternating | 562, 581, 565 | 578, 566, 574 |
| decode median in the window, 120 fps            |     40.5–41.4 |     34.6–35.3 |

At 60 fps both formats show 591–593 of 600, the same as section E's 592–593. At 120 fps MOG2 averages 573 against 569: within the spread between rounds (562–581). The misses are still mostly frames decoded but passed over (12–30 per run against 6–8 in flight), which is the presenting limit of section E. A faster decode cannot remove that. One earlier 120 fps round ran while another job loaded the Mac (1-minute load 5–6). In it both formats fell apart (before 359, MOG2 233), so it is kept in the JSON but left out of the table.

Result: MOG2 makes every decode cheaper (−17 % engine, −11 % Node at 4K) at the same size, and in the engine one frame comes back 5–6 times sooner. Window playback at 60 fps was already at its limit and stays there.
