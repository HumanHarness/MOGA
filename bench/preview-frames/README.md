# Frame-addressed desktop preview

In macOS Studio, turn on **Settings → General → Frame-by-frame preview (experimental)**. The device preference starts off, persists across launches and applies to all its project windows. The CLI and HTTP operations accept `framePreview`; omitting it retains the engine’s existing environment override. Its normal bake and bake_status operations use the native WebKit capture helper. Studio can request one frame or let its existing background queue fill a stretch. Preview resolution scales each side of the composition once. Export uses its own pipeline.

The current playhead chooses an exact picture by evaluated content, renderer, preview settings and media stamps. A RAM hit paints the stored RGBA. A disk hit reads a checksummed, independently compressed frame from the project's baked/frames directory. While a read or a capture is pending, the stage draws the current document live. Only the latest playhead can present a read. Capture can finish for an older request and publish its content-addressed file. The active segment identity gates the reply, and the UI coalesces a busy capture to its latest requested position. The timeline joins consecutive available frame numbers into one gray range. Each atomic frame publication updates the gray strip on both sides of the playhead. Its width represents one frame even while the rest of its second is being captured. Studio draws accumulated publications at the display refresh rate.

Decoded pictures share a 64 MiB per-stage LRU, with a maximum of 120 entries. The disk store uses the configured bake budget (2 GiB by default). The adaptive disk codec and its two-session NSH comparison are documented in [Lossless desktop frame compression](compression.md). The native helper captures opaque, 8-bit sRGB output. SDR source decode and composition occur before this cache. The display path unpacks Zstandard in the server and transfers RGBA to WebKit. Full and half of a 1920 × 1080 composition yield 1920 × 1080 and 960 × 540 pictures. Live DOM layout uses the composition's coordinates and live Code receives the selected backing scale.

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

The segment control also gave fast returns inside its decoded window, with jumps of 57.8 and 75.7 ms at full resolution. In the full-resolution lossless playback probe, 55 cached pictures were painted as the playhead moved from 1.0 to 2.8 seconds. The store used roughly 90 times the HEVC disk space at full resolution. Keep the device preference opt-in while comparing longer editing sessions under disk pressure. [Raw measurements](mac-mini.json)
