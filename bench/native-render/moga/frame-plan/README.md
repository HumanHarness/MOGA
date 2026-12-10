# Tagged cut frame tracer

The fixture is a MOGA project with an eight-frame, 96 × 64 SDR composition at 8 fps. A trimmed 4 fps clip holds samples across pairs of output frames. Frame 4 cuts to a trimmed 16 fps clip that skips alternate samples. An opaque red element leaves after frame 0. A moving square changes opacity beneath a transparent HTML/JS Code element. The Code element starts on frame 2 with a one-frame delay in its own clock. Frames 2 and 3 have the same Code time and different parameters.

## Run

From the MOGA repository root, with Node 26+, pnpm, FFmpeg and ffprobe on PATH, install the pinned dependencies and Playwright Chromium. The movies, captured Code planes and page pictures are checked in. The standalone consumer can replay a retained frame without a browser or display.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
tracer=bench/native-render/moga/frame-plan
node "$tracer/replay.ts" "$tracer/reference" "$tracer/fixture" 4 /tmp/cut-f4.png
node "$tracer/verify.ts"
```

On the shared Mac mini, run the last two Node commands through `~/.local/bin/heavy`. The verifier opens one headless Chromium with hardware graphics and accelerated video decode disabled, copies the project to a temporary directory, and closes the browser and local stage server on exit. It writes a new bundle to `out/` beside this README and checks it against the retained one. Pass a different output directory as its first argument to keep a separate run.

To reconstruct the source tags, run `node "$tracer/make-media.ts"` in a disposable checkout. The muxer and encoder version can change movie bytes. Use the checked-in inputs to reproduce the recorded revision.

## Check request order and edit boundaries with TLC

Run `pnpm verify:frame-plan` from the repository root with Node 26+ and Java available. The existing [TLC runner](../../../../formal/tlc.mjs) downloads and verifies the pinned tools jar. On the shared mini use `JAVA_TOOL_OPTIONS="-XX:ActiveProcessorCount=2 -Xmx512m" heavy pnpm verify:frame-plan`.

The [model](../../../../formal/frame-plan/FramePlan.tla) checks the eight-frame SDR fixture with a cut at each of the seven interior boundaries and three fast-clip trims (0, 1 or 3 output-frame intervals). It uses the retained source indices and reads observations from the real TypeScript planner. The harness compares full plans across all 44,100 ordered pairs of revision and frame requests, including negative and one-past-end indices, and checks rejection of fractional, nonfinite and unsafe indices separately. The unchanged fixture must also reproduce its retained plans.

TLC explores arbitrary sequences over those 210 requests. Independently specified invariants check revision, frame, PTS and source time base, last-index clamping, layer order, keyed opacity and position, and the delayed Code clock and parameter. Two negative controls must yield counterexamples: reuse the last answer when an edit keeps the same frame number, or keep the preceding clip's source at a cut. Pixel rendering, media decoding and asynchronous playback are covered separately by the stage verifier above.

The [scrub model](../../../../formal/frame-plan/Scrub.tla) checks asynchronous Code-layer seeks over two revisions and frames 2–5. New seeks may arrive during a reply or worker handoff, including a switch away from a revision and back while its reply is pending. Requests can repeat indefinitely. A stopped playhead must eventually display its final target if pending work completes. An idle worker must agree with the last request, and a retired generation must never publish a picture. TLC explores 480 reachable states with the final comparison and release of worker ownership in one step. Splitting that step across microtasks, or dropping the generation guard, must break the corresponding invariant.

For example, start settled at frame 2, request frame 2 again, and request frame 3 before the worker clears its running flag. A handoff that clears the flag unconditionally can strand frame 3. The separate [StageContent model](../../../../formal/stage/CONTENT.md) covers ownership of overlapping document loads through first paint. These models check ordering and eventual completion under their stated assumptions. They do not measure a frame deadline.

## Interface

| File or function                                                 | Contract                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `fixture/compositions/cut.json`, `fixture/media/*.mov`           | Ordinary stage project. The five blocks at the top of each movie encode the sample ordinal in the low four bits and the clip in bit 4, least significant bit on the left.                                                                                                                                                                                                                                                            |
| `media.ts` · `prepare(projectDir, compiled)`                     | Returns the SHA-256 revision of the compiled composition and its indexed inputs, plus a source table. The stage's `footageIndex` maps a still at composition fps to a presentation ordinal. ffprobe supplies integer decoded-frame PTS in the stream's original time base.                                                                                                                                                           |
| `plan.ts` · `planFrame(compiled, sources, revision, frameIndex)` | Node or browser. Returns one plan for a valid, zero-based integer frame. The verifier serves the tracer module to its Playwright page and passes `window.MOGA.compiled`. Recompute the revision and source table when inputs change.                                                                                                                                                                                                 |
| `reference/plans.json`                                           | Version 1. Address a picture by `(revision, frameIndex)`. Output PTS is `frameIndex` at `1/fps`. Traverse `elements` from bottom to top. Positions are centers in composition pixels. Each video names a project-relative file, presentation ordinal, integer PTS and rational seconds per tick. Each Code element carries HTML, seed, local integer frame and evaluated parameters. Its seek time in seconds is `localFrame / fps`. |
| `reference/code/*.png`                                           | Straight-alpha RGBA, one untransformed Code surface at its own dimensions. `plans.json.codePlanes` maps an output frame and element ID to its relative file. A desktop web view can instead draw the supplied HTML at that time with those parameters.                                                                                                                                                                               |
| `replay.ts` · `replay(plan, projectDir, bundleDir)`              | CPU composition of the fixture's unscaled, pixel-aligned videos, rectangles and Code surfaces over its opaque ground. FFmpeg decodes the requested input PTS. Node composites straight-alpha samples in paint order. The replay CLI checks the source digest.                                                                                                                                                                        |
| `reference/page/f<N>.png`, `reference/checks.json`               | Captured page pixels before encoding, build SHA, tool versions, tolerances, request order and per-request comparisons. Each observed PTS comes from reading the visible tag and looking up that decoded frame in the source stream.                                                                                                                                                                                                  |

For #876, replay both request orders in Node and a page with the same source table. For #878, #880 and #881, feed the serialized plans to the desktop consumer, reuse the movies and Code planes, and compare pre-encode output to the page PNGs. The retained baseline covers the small SDR fixture. A 4K backend can run the same case at its native fixture size before adding its own composition and capability checks.

## Checks

The stage page receives `renderFrameIndex(n)` on a single mounted composition. The production `Renderer.stills` entry point captures the same frames on a separate page. The verifier evaluates the TypeScript plan independently in Node and in the stage page. It checks visible IDs in document paint order, exact keyed values, actual source tags and PTS, Code timing and parameters, and every RGBA pixel. It captures the Code element separately through the runtime's sandboxed `CodeFrame` at the requested local time and parameters.

`oracle.ts` specifies the expected ordinals independently of the stage index and draws the expected pictures directly from the authored geometry, sample tags and colors. These are the source choices either backend should observe around the cut.

| Output frame | Clip | Sample |  PTS | Time base |
| -----------: | ---- | -----: | ---: | --------- |
|            3 | slow |      2 |  512 | 1/1024    |
|            4 | fast |      2 | 2000 | 1/16000   |
|            5 | fast |      4 | 4000 | 1/16000   |

The preview playhead also scrubs through `7,3,4,4` using `MOGA.scrub`. Each check waits for the requested video surface and the Code reply and records the selected surface in `checks.json.scrubResults`.

The second request order is `5,3,4,4,0,7,1,6,2,5`. Sample choices, plans, and Code alpha must match exactly. Every reordered page frame and Code plane must have identical RGBA to its first capture. Maximum absolute per-channel differences are 4 for authored pixels against the stage (the stage reads JPEG footage stills), 3 for CPU composition against the stage, and 2 for the normal still renderer or a retained page against the stage. Comparisons include all pixels and channels, with no masks or allowed outliers.
