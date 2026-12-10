# Metal preview experiment in the macOS Studio

Run the real NSH Studio with a four-track 4K PQ project, choose its WK page or explicitly mount an experimental Metal view, and compare the same six seconds. Ordinary Studio opens its WK stage. All experiment instrumentation, the input project, generated test entry and custom host live in a disposable working directory.

The supported compositions are `quad-fx` and `quad-mmd`, playing 26–32 s at 60 fps. Each track has its own source time, scale, rotation, rounded mask, opacity and blur. The native arm reads AVFoundation x420 IOSurfaces, composites the tiles in an MTKView and drives Studio’s playhead. In the MMD scene, a transparent WKWebView above the tiles runs the project’s top code layer with the keyed camera and skeleton. Playback is automatic and ends after the held-frame checks. Use ordinary Studio for editing, other projects, other intervals, audio, export and HDR mastering.

## Prepare a checkout

Use an unlocked Mac with Metal, the macOS 26 or later SDK and Screen Recording permission. Keep one display active and the stage clear during sampling. Install the checkout’s Node/pnpm dependencies, npm, ffmpeg/ffprobe, Python 3.9+ with Pillow, stable Rust/Cargo, Xcode Command Line Tools and the [NSH 0.9.0 macOS CLI](https://github.com/longbridge/nsh/releases/tag/v0.9.0). Put the unpacked CLI’s `bin` directory on PATH. The historical runs used Apple silicon.

```sh
pnpm install --frozen-lockfile
out=$(mktemp -d)
lab=bench/studio-metal
python3 -m venv "$out/python"
"$out/python/bin/pip" install Pillow
heavy bash "$lab/setup.sh" "$out"
heavy bash "$lab/build-host.sh" "$out"
```

Run in the repository root. On the shared Mac, `heavy` waits for load and memory headroom. On a personal Mac without that utility, run the command following it directly. Setup archives the current commit, stages its Studio and generates the two compositions from the checked-in fixture files. It bundles Three.js r169 with the original PMD/VMD model, and remuxes two public [Apple streaming examples](https://developer.apple.com/streaming/examples/) to four independent track paths. To reuse downloaded footage, pass a directory containing those remuxed `track0.mp4` and `track1.mp4` as the second setup argument. Both options generate a fresh media library and source indexes.

The host build downloads checksum-pinned NSH 0.9.0 sources, registers the fixture GPU view, links the Rust frame planner and Objective-C++ adapter, and builds a separate ScreenCaptureKit observer. The disposable Studio omits the optional Dock icon module so the NSH CLI uses this host. Normal Studio, the installed NSH runtime and user projects keep their own configuration.

## Launch and verify

```sh
# Studio WK control
heavy caffeinate -du python3 "$lab/run.py" "$out" --scene quad-fx --audit
# Explicit Metal playback
heavy caffeinate -du python3 "$lab/run.py" "$out" --scene quad-fx --metal --audit
# Reverse the order for the scene with the keyed model
heavy caffeinate -du python3 "$lab/run.py" "$out" --scene quad-mmd --metal --audit
heavy caffeinate -du python3 "$lab/run.py" "$out" --scene quad-mmd --audit

heavy "$out/python/bin/python" "$lab/summarize.py" --output "$out/report" "$out"/studio/*.1
"$out/python/bin/python" "$lab/pictures.py" "$out/report"
```

Run one window at a time. Each trial waits for the usual WK stage to become ready before mounting the chosen surface. Omitting `--metal` selects the page control. If the host, renderer or display is unavailable, the trial fails with logs in its run directory. Resume ordinary Studio with its usual launch command. For another trial choose a fresh `--run 2` (or higher). For CPU/footprint, repeat both arms in alternating order **without** `--audit` to measure the host with the display observer off. Use a new report directory for each analysis.

`summary.json` records submitted timeline IDs, per-track source accuracy, held frames, model updates, resource samples and positive Metal drawable presentation timestamps inside the playback interval. The frame ledger joins the independently probed packet index to AVSampleCursor byte ranges and applies the track’s edit list. It records each track’s observed PTS and error (tolerance 0.1 ms). WK replies can identify a painted VideoFrame or an indexed parked still. WK exposes no comparable per-frame presentation timestamp.

The audited runs sample a 174 × 98 crop of the displayed stage, check for intervening windows and compare both parked frames with the saved Studio window. An unobstructed, covered trial with changing pixels is eligible for on-screen reporting. Independently updating video and model layers can change more than once per timeline frame. Dropped timeline frames remain in the report. Incorrect submitted frames, missing native presentation receipts, model errors or a failed display audit cause analysis to exit with an error. The contact sheet and picture scores compare the parked stage in SDR sRGB at 26 and 32 seconds.

[Historical measurements and pictures](RESULTS.md) · [Paired observations](observations.json)
