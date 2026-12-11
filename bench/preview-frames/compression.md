# Lossless desktop frame compression

The adaptive writer reduced storage by **38.6% at full resolution** and **22.3% at half resolution** across these four eight-frame compositions. Full-resolution native footage went from 16.42 to 9.11 MiB. Background bake time increased for that shot. For that shot the median disk seek through the NSH host bridge was 35.0 ms with the baseline and 22.0 ms with the candidate. The candidate ranged from 21 to 36 ms.

## What FilmCraft stores

FilmCraft stores full-resolution ProRes 422 QuickTime previews per content-hashed segment or subrange, publishes them by rename and substitutes a decoded preview frame during playback. It also implements a byte-budgeted in-memory LRU of decoded/rendered frames. These are verified details of FilmCraft at commit `d8a063ef3aa147533214e6da5492a30e66d94ac4`. The RGBA predictor, thresholds and Zstandard parameters here come from MOGA's measurements. [FilmCraft engine](https://github.com/storytold/filmcraft/blob/d8a063ef3aa147533214e6da5492a30e66d94ac4/crates/engine/src/previews.rs#L1-L23) · [FrameCache](https://github.com/storytold/filmcraft/blob/d8a063ef3aa147533214e6da5492a30e66d94ac4/crates/media/src/cache.rs#L23-L70)

## Search and decision

1. Screened RGBA, left-pixel subtraction, previous-row subtraction and previous-row XOR with Zstandard levels 1–3 and fast settings. Each candidate processed exactly the same four captured frames in each cell. Each round measured compression, bounded decompression and restoration, then compared every byte with the capture. Each cell ran one warmup and five measured rounds with varying order.
2. Tried 16, 128, 512 and 1024 KiB zlib output chunks, then three hash table sizes and fast/double-fast strategies. Tuning Zstandard alone gave small space reductions for the screencast. Previous-row subtraction saved much more space for the photo and natural footage. It added work to flat graphics. Negative level −1 produced the same sizes as 3 on this Node build. Levels −2, −3, −4 and −8 were tested separately.
3. The writer samples 256 adjacent horizontal pixel pairs. For at most 32 different pairs it keeps raw RGBA at level 1. For 33–128 it uses raw RGBA at level 2. Above 128 it subtracts the previous row of 32-bit pixels modulo 2³² and uses level 1. A preliminary cutoff of 32 also transformed the screencast, gaining 15% on full-size files at a cost of about 1.7 ms per frame to encode and 4.7 ms to read versus baseline. The selected cutoff keeps that path cheaper. These thresholds are empirical.
4. The encoder uses up to 512 KiB per output chunk. The decoder knows the allowed RGBA length before opening the native stream. It uses that length plus one spare byte for its output chunk and enforces the exact length. A separate untimed probe counted 508 native zlib callbacks at 16 KiB, 17 at 512 KiB and 2 with the sized output for one full frame. Half resolution gave 128, 5 and 2. Capture, media seeks, the native host bridge, HTTP transfer and presentation still contribute to the operation.
5. The final alternative set level −2 for predicted inputs of at least 4 MiB. Full-size native footage took 11.89 MiB, and its eight-frame bake median was 258 ms against 233 ms in its matched control. The larger files bought little end-to-end time. We selected level 1 for predicted frames, prioritizing retained editing time at a fixed disk budget.

Every file starts with the existing SHA-256 of its basename and payload. An ordinary Zstandard payload is still read directly. A predicted payload begins with ASCII `MUP1` and a little-endian row width, followed by one independent Zstandard frame. The first row is literal. Inverse addition restores every RGBA byte, including alpha and hidden RGB. The writer spends at most one extra RGBA frame while predicting and restores in place on read. The existing per-frame size limit is 32 MiB, the per-stage decoded LRU is 64 MiB/120 entries and the default disk budget is 2 GiB. Actual published bytes, including headers, count towards pruning.

## Measurements

Apple M2 Pro, 10 cores, 32 GB, macOS 27.2.1, Node 26.13.1, Zstandard 1.5.7, ffmpeg 9.1, NSH 0.9.0 (24aaed6). All trials used one native capture view, one NSH macOS test worker and one libuv worker on the shared machine. Both sizes had a full-canvas source with 24 graphic overlays, text and a moving marker, except the graphics control which used the same overlays on a solid background. The native 1920 × 1080 H.264 source is Jellyfish (29.97 fps). The repository's 1600 × 1000 studio-take screencast was cropped and scaled to a full-canvas 1080p H.264 input. The still uses the repository's coffee photo. The test timeline samples eight frames over one second. [Jellyfish media](https://test-videos.co.uk/vids/jellyfish/mp4/h264/1080/Jellyfish_1080_10s_5MB.mp4)

Each timing cell below gives the median [min–max] of 12 rounds, six in each of two independent NSH sessions. Within a session the baseline and candidate alternate which goes first. Bake is the wall time of an eight-frame fresh registry operation, including native capture and file publication. Both arms sometimes reuse a loaded capture page, which accounts for part of the bake spread. Size is the total file bytes for those eight frames. Encode is the time to generate the full checksummed record for one captured frame. Read includes opening the warm filesystem file, checking SHA-256, decompressing and restoring RGBA. For encode and read, each round contributes the median of frames 6, 2 and 5.

The native NSH WebView sends a seek through its real host bridge, receives the production `frame` message, scrubs the stage, fetches through the normal HTTP route and paints its baked canvas. The clock stops after `putImageData`. Each trace uses a fresh stage, jumps to 6, 2 and 5 (three verified disk requests), then returns to 2 (RAM). Each displayed canvas is hashed against an independent WebKit capture. This measures the NSH stage path with an automated playhead, a warm filesystem cache and a short sequence. It excludes physical mouse input, Studio sidebar layout, monitor scanout and sustained playback.

| Content           | Detail | Writer    | Eight files, MiB | Encode, ms/frame |   Read, ms/frame | Fresh bake, ms/8 frames |   Disk scrub, ms |    RAM scrub, ms |
| ----------------- | ------ | --------- | ---------------: | ---------------: | ---------------: | ----------------------: | ---------------: | ---------------: |
| H.264 jellyfish   | Full   | baseline  |           16.424 | 15.5 [12.8–17.8] | 15.1 [10.6–16.1] |     228.4 [163.1–363.6] | 35.0 [35.0–36.0] |    8.0 [7.0–9.0] |
| H.264 jellyfish   | Full   | candidate |            9.112 | 14.0 [13.7–21.3] | 15.3 [10.7–16.7] |     256.7 [192.2–325.1] | 22.0 [21.0–36.0] |    8.0 [6.0–8.0] |
| H.264 jellyfish   | Half   | baseline  |            5.840 |    3.9 [3.7–4.0] |    3.1 [2.9–7.5] |      170.5 [52.8–260.3] | 26.0 [24.0–26.0] | 12.0 [11.0–13.0] |
| H.264 jellyfish   | Half   | candidate |            4.261 |    4.3 [4.0–5.0] |    4.1 [2.1–4.3] |      194.9 [61.2–245.2] | 26.0 [25.0–26.0] | 12.0 [11.0–13.0] |
| Studio screencast | Full   | baseline  |            8.165 |   8.0 [7.6–10.6] |   8.0 [7.6–13.3] |     211.8 [140.2–262.0] | 34.0 [21.0–35.0] |    7.0 [6.0–9.0] |
| Studio screencast | Full   | candidate |            7.825 |    8.9 [8.8–9.6] |    3.4 [3.3–3.8] |     220.6 [122.1–274.3] | 21.5 [20.0–22.0] |    7.5 [6.0–9.0] |
| Studio screencast | Half   | baseline  |            2.563 |    2.3 [2.3–2.6] |    2.3 [1.8–7.9] |      161.7 [39.2–258.8] | 26.0 [25.0–27.0] | 12.0 [11.0–13.0] |
| Studio screencast | Half   | candidate |            2.487 |    2.7 [2.5–3.2] |    1.2 [1.1–1.8] |      178.5 [37.0–229.1] | 26.0 [25.0–27.0] | 12.0 [12.0–14.0] |
| Photo             | Full   | baseline  |           29.583 | 21.8 [19.1–24.6] | 16.9 [15.3–17.8] |     278.0 [227.9–325.0] | 35.0 [35.0–36.0] |    8.0 [5.0–8.0] |
| Photo             | Full   | candidate |           16.298 | 20.9 [19.9–27.4] |  17.7 [9.8–18.3] |     285.8 [247.7–362.7] | 35.0 [33.0–36.0] |    7.0 [5.0–8.0] |
| Photo             | Half   | baseline  |            8.186 |    5.0 [4.9–5.1] |    3.6 [3.3–7.5] |      106.5 [61.1–154.0] | 26.0 [25.0–26.0] | 12.0 [12.0–15.0] |
| Photo             | Half   | candidate |            6.133 |    5.2 [5.1–7.4] |    4.6 [2.6–5.3] |      109.3 [58.7–149.9] | 26.0 [25.0–27.0] | 12.0 [11.0–13.0] |
| Graphics          | Full   | baseline  |            0.051 |    1.0 [0.9–1.4] |    9.4 [5.2–9.8] |      114.8 [73.4–157.3] | 22.0 [21.0–35.0] |    8.0 [7.0–9.0] |
| Graphics          | Full   | candidate |            0.051 |    0.9 [0.8–1.0] |    0.9 [0.8–1.2] |      118.1 [74.6–157.7] | 22.0 [21.0–23.0] |    7.0 [4.0–8.0] |
| Graphics          | Half   | baseline  |            0.022 |    0.3 [0.2–0.4] |    1.2 [1.2–1.5] |       63.5 [22.2–108.3] | 26.0 [25.0–26.0] | 12.0 [12.0–13.0] |
| Graphics          | Half   | candidate |            0.022 |    0.3 [0.2–1.0] |    0.5 [0.4–1.2] |       63.9 [22.2–107.0] | 26.0 [25.0–27.0] | 12.0 [11.0–13.0] |

## Reproduce

Use a Mac with the repo dependencies, ffmpeg and the NSH macOS runtime available. The baseline object `6f1af756223532cd38359e37125f2d53a26ea854` must be present locally. The desktop harness loads that commit's original reader and bake writer alongside the current ones. The fixture checks the input SHA-256, native footage motion outside the overlays, each displayed frame and every timed read. The experiment removes its temporary project and closes its window, capture helper and loopback server.

```sh
mkdir -p out/bench
curl -fL --max-filesize 5500000 --max-time 60 \
  https://test-videos.co.uk/vids/jellyfish/mp4/h264/1080/Jellyfish_1080_10s_5MB.mp4 \
  -o out/bench/Jellyfish_1080_10s_5MB.mp4
export UV_THREADPOOL_SIZE=1 MOGA_CAPTURE_VIEWS=1
for sweep in levels tune params speed; do
  heavy node bench/preview-frames/compression.mjs --"$sweep" > "out/bench/compression-$sweep.json"
done
for session in 1 2; do
  heavy node bench/preview-frames/compression-desktop.mjs > "out/bench/compression-nsh-$session.json"
done
heavy node --test --test-concurrency=1 test/bake-compression.test.ts test/bake-prune.test.ts
heavy node bench/preview-frames/verify.mjs
```

The source SHA-256 is `1d17815c748e974a9fad25d67d1901d0a2160fd6c7052640ac66670f64d67171`. Raw NSH rows include individual disk seeks and frame reads. Each microbenchmark row records capture hashes and every candidate's five [median encode ms, median decode ms, total bytes] triples for four frames. The preliminary NSH entries `low-cutoff` and `fast-full` give [median, min, max] for the discarded alternatives. [NSH measurements](compression-runs.jsonl) · [Codec sweep](compression-screen.jsonl)
