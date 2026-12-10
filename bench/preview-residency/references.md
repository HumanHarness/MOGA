# Composite scrub frames in the Stage

The bounded reference pool warrants review for active scrub revisits. On the 1080p six-frame trim,
the Stage displayed 49 exact composites over 60 pointer moves, up from 9 with segments. The final
landing took 9 ms versus 69 ms. First-use and selection measurements are below along with the
high-variance result for distant jumps.

## Reproduce

Use an isolated checkout on macOS with Node 26, Playwright WebKit, ffmpeg and ffprobe.
Run from the repository root. The preparation creates a new `out/ref-mixed` directory.
The input is the public `kiko-promo-film@1.0.0` project (also called extract-taste).
The preparation copies its sources, adds a moving 320 × 180 H.264 clip and a time-dependent code overlay to
the world composition, then publishes seconds 0, 1 and 4 at both sizes. The original camera, components,
text, images, grade and 30 fps timing remain in the project.

```sh
mkdir -p out
MOGA_CAPTURE=off heavy node bench/preview-residency/mixed.mjs "$PROJECT"
heavy node bench/preview-residency/ref-check.mjs out/ref-mixed
heavy node bench/preview-residency/host.mjs out/ref-mixed 5
heavy node bench/preview-residency/host.mjs out/ref-mixed 5 --pointer
heavy node bench/preview-residency/host.mjs out/ref-mixed 5 --landings
```

Both experiments drive the production Stage host with the same 960 × 540 viewport.
Each trial launches a fresh WebKit process. Modes rotate and the order of resolutions reverses each round.
A segment-only page receives the baked player from the merge of #918 at `1ce2082f`. The RGBA page receives
the module from `b7223bcd`. The reference page runs the candidate from the working tree.
The same server serves every other file. The published segments are 480 × 270 or 1920 × 1080 HEVC.

The serialized trace issues a frame message, waits for its corresponding shown acknowledgement, and inspects
the baked canvas at that instant. It reverses the traversal, trims across the one-second boundary, jumps
between second 0, 1 and 4, and repeats with a layer selected. For the held-marker trace it waits for an exact
picture, allows 120 ms of inspection, then moves on. An additional return follows a 2.4-second idle.
First drag starts in a fresh Stage with no scrub traversal. The first held visit comes after other gestures.

The independent input trace delivers a move every 16.7 ms from a worker. The Stage may coalesce those moves.
It counts acknowledgements, exact composites at acknowledgement and time from the last move to an exact
landing. A selected video layer exercises the live geometry path. Playback receives a real click so both
modes get the same Web Audio activation. This covers the Stage boundary. The traces use scripted hand
positions and a loopback server. Native window event delivery and the browser Studio's drag throttling
are outside the measurement.

Each condition runs five times. Exact pixel checks run after timing. Four distinct frames in each resolution
are read twice and compared by SHA-256 against the segment control. Reference draws are counted by object
identity, including during the pixel check. The held-reference charge counts aligned decoded surfaces.
Process figures are sampled peaks at 200 ms for the Playwright browser, content, networking and GPU processes.
RSS includes shared pages and omits driver allocations. The independent input trace also records host-wide
VideoToolbox decoder service RSS separately.

## Measurements

Apple M2 Pro, macOS 27.2.1, Playwright 1.65.0 and WebKit 2388. The final runs used Node 26.13.1.
Numbers in parentheses give the minimum and maximum of five runs. Immediate counts below use the number of
input moves as the denominator, including moves the Stage coalesced. Each trim repeats frames 27–32 across
the one-second boundary. The wide trace alternates among three distant seconds while the input clock keeps moving.

| 60 Hz input                    | Baked size  |      Segments |    References |
| ------------------------------ | ----------- | ------------: | ------------: |
| first immediately exact        | 480 × 270   |    34 (31–34) |    33 (29–36) |
| first immediately exact        | 1920 × 1080 |    32 (30–34) |    31 (30–31) |
| reverse immediately exact      | 480 × 270   |       2 (2–3) |    34 (30–36) |
| reverse immediately exact      | 1920 × 1080 |       2 (2–4) |       8 (8–9) |
| trim immediately exact         | 480 × 270   |    13 (10–15) |    55 (54–58) |
| trim immediately exact         | 1920 × 1080 |      9 (5–10) |    49 (45–52) |
| wide immediately exact         | 480 × 270   |       0 (0–2) |      6 (5–13) |
| wide immediately exact         | 1920 × 1080 |       0 (0–1) |       1 (0–2) |
| selectedTrim immediately exact | 480 × 270   |     10 (7–12) |    14 (11–14) |
| selectedTrim immediately exact | 1920 × 1080 |      9 (4–10) |       5 (5–9) |
| trim release to exact (ms)     | 480 × 270   |    42 (38–80) |     12 (0–13) |
| trim release to exact (ms)     | 1920 × 1080 |    69 (60–86) |      9 (3–14) |
| wide release to exact (ms)     | 480 × 270   | 154 (141–204) |   96 (91–142) |
| wide release to exact (ms)     | 1920 × 1080 | 112 (110–199) | 188 (124–209) |
| play start (ms)                | 480 × 270   |   64 (58–104) |   93 (63–108) |
| play start (ms)                | 1920 × 1080 |    80 (56–81) |    58 (56–64) |
| skipped film frames            | 480 × 270   |       0 (0–0) |       0 (0–0) |
| skipped film frames            | 1920 × 1080 |       0 (0–0) |       0 (0–0) |

| One outstanding request     | Baked size  |      Segments |             RGBA |    References |
| --------------------------- | ----------- | ------------: | ---------------: | ------------: |
| Stage load (ms)             | 480 × 270   | 308 (299–339) |    319 (307–398) | 308 (295–340) |
| Stage load (ms)             | 1920 × 1080 | 312 (305–321) |    315 (295–331) | 312 (303–347) |
| first drag P95 (ms)         | 480 × 270   |    24 (24–30) |       22 (16–25) |    25 (22–27) |
| first drag P95 (ms)         | 1920 × 1080 |    28 (23–28) |       17 (16–31) |    23 (22–26) |
| held revisit P95 (ms)       | 480 × 270   |  102 (94–103) |          6 (5–6) |       5 (5–6) |
| held revisit P95 (ms)       | 1920 × 1080 |  102 (98–111) |         5 (5–14) |      5 (4–10) |
| first visit after idle (ms) | 480 × 270   |   90 (75–106) |      91 (78–104) |    88 (75–90) |
| first visit after idle (ms) | 1920 × 1080 |    86 (81–88) |      91 (84–104) |    90 (83–95) |
| readback wall time (ms)     | 480 × 270   |       0 (0–0) |    195 (139–235) |       0 (0–0) |
| readback wall time (ms)     | 1920 × 1080 |       0 (0–0) |    626 (560–633) |       0 (0–0) |
| peak browser RSS (MiB)      | 480 × 270   | 863 (849–879) |    851 (828–887) | 811 (801–839) |
| peak browser RSS (MiB)      | 1920 × 1080 | 887 (882–896) | 1075 (1067–1097) | 832 (817–851) |

The old RGBA path synchronously read back the displayed canvas. On the full-size trace its median total
readback was 626 ms. The reference path issued zero readbacks during the gestures. Sampled browser RSS
peaked at 851 MiB across the five full-size reference runs. The corresponding median peak for the separate,
host-wide VideoToolbox decoder service was 173 MiB with references and 171 MiB for segments.

The full-size pool reached eight NV12 handles and 31.875 MiB charged. At quarter size the largest observed
pool held 47 handles and 14.69 MiB charged. The decoder owns its own handle for each sample.
A cloned handle pins the underlying picture until closed. Charge uses coded dimensions rounded up to
64 pixels in both axes, at two bytes per pixel, with at most 96 handles and the smaller of 32 MiB or
a quarter of the Stage's pressure-adjusted picture budget. Unpriced layouts and a sample too large for the
budget pass through the existing decoder. The charge bounds admitted pictures and does not measure
driver allocations or total process memory.

## Iterations and correctness

The first reference implementation at `473c16c8` drew resident pictures even while the Stage had to
paint live geometry for a selected video. Full-size selected trim acknowledgement P95 was 26 ms
(24–29) against 16 ms (16–16). The candidate bypasses admission and reuse when the live tree must paint.
Initially a hit across seconds closed the open decoder. In the independent input test, the full-size trim
landed in 91 ms (78–123) against 58 ms (53–72). Retaining the single open decoder across hits lets the
next uncovered sample reuse it. Playback drops the scrub references and uses its normal decoder lookahead.

An early playback probe started audio from a script after the gesture sequence. The two modes took
different paths through Web Audio's transient activation window. The real-click results in the table
use the same activation on both sides. They skipped zero film timestamps. Starting at the actual
released playhead also skipped zero timestamps in every mode and resolution.

The Stage test edited the active group's background and a code layer, switched to a published and an
unpublished resolution, withdrew the index and injected a short byte range before republishing. The
retired pictures could not serve any of those requests. Idle release, pagehide and a thrown clone closed
every observed retained handle. Full-size frames bypassed a simulated reduced iPhone budget and an
opaque format. Chromium with the fixture's HEVC stream fell back to the live tree, as did a page with its
decoder disabled. All six original segment files and the index had identical SHA-256 hashes after the
fault-injection run. The mixed-media render test also exercised real segment deletion and rebaking.

Individual trial values and checked pixel hashes are in [the measurement data](ref-results.json).

## Wide landings at full resolution

One fixed distant jump landed in a median 188 ms with references and 112 ms with segments. To check
the sensitivity to that last timestamp, each of five additional trials made ten sweeps across the
unpublished seconds and ten bursts of distant jumps with different landing frames. Each sweep lasted
32 pointer moves and each jump burst lasted 36. Input remained independent of the Stage.

| Per-trial measure, median (min–max)     |      Segments |      References |
| --------------------------------------- | ------------: | --------------: |
| Median sweep landing, ms                |    75 (66–80) |  65.5 (59.5–72) |
| P95 sweep landing, ms                   |  103 (96–118) |     99 (98–110) |
| Median jump landing, ms                 | 136 (134–153) | 129.5 (103–140) |
| P95 jump landing, ms                    | 200 (194–211) |   178 (147–219) |
| Immediately exact across 360 jump moves |       1 (0–2) |       16 (9–26) |

Most distant jumps still miss eight retained pictures. These runs support a local revisit benefit at
1080p. They do not establish a consistent tail-latency benefit for a large random working set.
After two seconds idle, the Stage releases the references. The timeline's grey coverage continues
to derive from the published segment index.

## Check on the current main branch

The product commit `0bf8c574` was applied to `9404b9cc`, which includes #918 and the newer bake-key epoch in #929. Six segments were baked afresh from the same sources. The checks below compare each mode against those same new segment bytes. Each number is the median of five trials and its range.

| Stage operation                           | Baked size  |      Segments |    References |
| ----------------------------------------- | ----------- | ------------: | ------------: |
| Fresh load, ms                            | 480 × 270   | 309 (304–339) | 314 (299–319) |
| Fresh load, ms                            | 1920 × 1080 | 313 (307–321) | 319 (303–327) |
| First 60 Hz drag, exact moves / 40        | 480 × 270   |    33 (32–33) |    31 (30–35) |
| First 60 Hz drag, exact moves / 40        | 1920 × 1080 |    31 (30–35) |    31 (30–34) |
| Reverse, exact moves / 40                 | 480 × 270   |       3 (2–3) |    33 (30–34) |
| Reverse, exact moves / 40                 | 1920 × 1080 |       3 (2–4) |      8 (8–11) |
| Trim, exact moves / 60                    | 480 × 270   |    11 (11–15) |    56 (50–59) |
| Trim, exact moves / 60                    | 1920 × 1080 |     11 (9–17) |    52 (50–53) |
| Trim landing, ms                          | 480 × 270   |    52 (46–67) |     11 (0–13) |
| Trim landing, ms                          | 1920 × 1080 |   69 (59–114) |     11 (0–13) |
| Four held marks, request-to-exact P95, ms | 480 × 270   |  100 (96–103) |       5 (5–5) |
| Four held marks, request-to-exact P95, ms | 1920 × 1080 | 102 (101–112) |       5 (5–6) |
| Wide stress landing, ms                   | 480 × 270   |  186 (41–200) |   95 (84–112) |
| Wide stress landing, ms                   | 1920 × 1080 | 183 (118–194) |  181 (11–197) |
| Selected trim acknowledgement P95, ms     | 480 × 270   |    15 (15–16) |    15 (15–16) |
| Selected trim acknowledgement P95, ms     | 1920 × 1080 |    16 (15–17) |    16 (16–17) |
| Start playing from released frame, ms     | 480 × 270   |    25 (24–26) |    26 (21–34) |
| Start playing from released frame, ms     | 1920 × 1080 |    39 (21–40) |    22 (21–30) |
| Peak browser RSS, MiB                     | 480 × 270   | 867 (838–879) | 832 (814–858) |
| Peak browser RSS, MiB                     | 1920 × 1080 | 877 (866–882) | 814 (812–836) |

The fixed wide jump had a large spread in both modes. The full-resolution local trim and the four-marker revisit reproduced on this base. All 40 fresh-browser trials passed pixel comparison within their resolution. Both pointer and from-playhead playback had zero skipped film timestamps in these windows.

The production patch was then rebased to `195ac436` (the desktop producer integration in #930) as
`de2beebd`. The Stage runtime and the mixed-media consumption test are byte-identical to the timed
product commit. The new base consumed the previously published version-2 segments and passed the
edit, detail, withdrawal, failed-read and resource-release checks again. The three NSH web tests
covered the grey count and track in light and dark and switching back to a partially published detail.
