# Frame-addressed desktop preview

> **Recorded, no longer runnable as a whole.** The scripts that drove the WebKit capture helper (moga-capture) were removed with it when the engine took over baking (#1501, docs/decisions/studio.md#baked-frames). The numbers below stay as measured; the remaining scripts still run.

In macOS Studio, frame preview is on by default (**Settings → General → Frame-by-frame preview**, decided 2026-12-11 on the window-scale runs below). The device preference persists across launches and applies to all its project windows. The CLI and HTTP operations accept `framePreview`; omitting it retains the engine’s existing environment override. Its normal bake and bake_status operations use the native WebKit capture helper. Studio can request one frame or let its existing background queue fill a stretch. Preview resolution scales each side of the composition once. Export uses its own pipeline.

The current playhead chooses an exact picture by evaluated content, renderer, preview settings and media stamps. A RAM hit paints the stored RGBA. A disk hit reads a checksummed, independently compressed frame from the project's baked/frames directory. While a read or a capture is pending, the stage draws the current document live. Only the latest playhead can present a read. Capture can finish for an older request and publish its content-addressed file. The active segment identity gates the reply, and the UI coalesces a busy capture to its latest requested position. The timeline joins consecutive available frame numbers into one gray range. Each atomic frame publication updates the gray strip on both sides of the playhead. Its width represents one frame even while the rest of its second is being captured. Studio draws accumulated publications at the display refresh rate.

Decoded pictures share a 64 MiB per-stage LRU, with a maximum of 120 entries. The disk store uses the configured bake budget (16 GiB by default on a computer). The adaptive disk codec and its two-session NSH comparison are documented in [Lossless desktop frame compression](compression.md). The native helper captures opaque, 8-bit sRGB output. SDR source decode and composition occur before this cache. The display path unpacks Zstandard in the server and transfers RGBA to WebKit. Full and half of a 1920 × 1080 composition yield 1920 × 1080 and 960 × 540 pictures. Live DOM layout uses the composition's coordinates and live Code receives the selected backing scale.

## Reproduce

With the repo dependencies installed, ffmpeg available, and a working WebKit capture helper, run:

```sh
MOGA_CAPTURE_VIEWS=1 node bench/preview-frames/verify.mjs
```

The harness transcodes the repository's studio-take shot into a full-frame 1920 × 1080 H.264 input. The 30 fps timeline includes a text layer, 30 background or decorative shapes and one animated marker. On each detail setting it edits X from 10 → 100 to 10 → 200 between 1 and 3 seconds. It checks screenshot positions before the background bake, the partially available timeline, a held disk read across edits, the first newly published frame, a RAM hit after deleting its disk file, exact lossless RGBA, and clean recaptures at six frames. A separate HEVC control uses the same edited composition and capture inputs. The verifier removes its temporary project after recording file sizes and timings.

`diskMs`, `ramMs`, and `segmentMs` measure a Playwright scrub call until the baked canvas becomes visible, with a screenshot position check on every sample. Five distinct targets are each followed by a nearby seek and a return. Segment reads can hit the decoder's existing window. Timing includes the test driver and WebKit scheduling. The animation callback counts are samples of overlay visibility; they do not measure monitor presentation. The small editing window and one source limit conclusions about sustained playback and longer timelines.

## Measured on the shared Mac mini

The 93-frame fixture reused frames 0–30 after the edit. Requesting frame 45 populated that single missing frame, followed by 61 background captures. Both detail settings performed zero video encodes on the image path. For frame 60 the displayed canvas matched the capture byte for byte. Six independent captures per detail matched the disk bytes. The read held across an edit was delivered with the newer document already installed.

| Preview size | Five disk reads, median | Five RAM returns, median | Lossless files for edited film | Same film in HEVC |
| ------------ | ----------------------: | -----------------------: | -----------------------------: | ----------------: |
| 1920 × 1080  |                 32.4 ms |                   2.5 ms |                      92.55 MiB |          1.03 MiB |
| 960 × 540    |                 32.0 ms |                   1.4 ms |                      29.57 MiB |          0.35 MiB |

The segment control also gave fast returns inside its decoded window, with jumps of 57.8 and 75.7 ms at full resolution. In the full-resolution lossless playback probe, 55 cached pictures were painted as the playhead moved from 1.0 to 2.8 seconds. The store used roughly 90 times the HEVC disk space at full resolution. Longer editing sessions under disk pressure were compared next, at the window's bake size (below). [Raw measurements](mac-mini.json)

## At the window's bake size (default on)

`scenarios.mjs --scale S` bakes at S of the composition, as Studio's `bakeScaleFor(window share)` does: a 4K film in a 1920 × 1080 window at 1x bakes at 0.5. Mac mini (M2 Pro, 32 GB), Jellyfish footage, 16 edits, 16 GiB budget, each run at low priority (`nice`). Off → on:

| Scenario (scale)       |  Cold bake, s | Scrub jump / back, ms        | Edit to baked, ms | Play cached / live, 2 s | Disk, MiB    |
| ---------------------- | ------------: | ---------------------------- | ----------------: | ----------------------- | ------------ |
| 4k-three-clips (0.5)   |   78.7 → 97.2 | 490.9 / 264.2 → 41.3 / 3.8   |       2,831 → 452 | 157 / 0 → 158 / 0       | 323 → 8,238  |
| 4k-three-clips (1)     | 114.0 → 150.8 | 380.3 / 275.6 → 127.5 / 13.8 |       7,158 → 474 | 145 / 0 → **47 / 112**  | 677 → 13,862 |
| 1080-grid (1)          |   34.9 → 45.9 | 283.4 / 86.9 → 72.7 / 6.6    |       2,031 → 339 | 150 / 0 → 152 / 0       | 406 → 11,538 |
| code-nested-camera (1) |   21.7 → 21.3 | 135.5 / 39.5 → 52.9 / 13.2   |       1,677 → 267 | 147 / 0 → 148 / 0       | 324 → 3,455  |
| long-groups (1)        | 138.6 → 178.6 | 148.3 / 52.0 → 60.7 / 8.0    |       1,677 → 302 | 150 / 0 → 152 / 0       | 570 → 16,352 |

At the window's size every scenario plays as much from the cache with frame preview on as off, scrubs 2–12× faster (jumps back 6–70×) and shows the edited frame baked 4–15× sooner, for a cold bake up to 30 % longer and 10–40× the disk. Frame preview is on by default on macOS from this run. The one regression is 4K baked whole (a 4K film in a window that can show all of it, such as 1920 × 1080 at 2x): each frame decodes to 33 MiB and the read-ahead falls behind, so most of the 2 s played live. [Raw](scenarios-mac-mini-window-4k-05.json), [4K whole](scenarios-mac-mini-window-4k-1.json), [others](scenarios-mac-mini-window-rest.json).
