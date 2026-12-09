# Native render experiment

Research, not product code: can video frames be drawn without a browser, faster, from an HTML-like source whose
every property and keyframe a person can edit?

- `js/scene.mjs`: one heavy poster (1350 rounded rects + 8 lines of text, 1920x1080) as a pure function of the frame.
- `js/chrome-dom.mjs`, `js/node-canvas.mjs`, `js/takumi.mjs`, `vello/`: the same scene in Chrome (DOM + screenshot,
  Canvas2D), native Skia, Takumi and Vello on the GPU.
- `format/`: the prototype format (`sample.vf.xml`), its parser, property listing and write-back (`engine.mjs`), a
  parallel renderer (`render.mjs`) and the UI-to-pipeline seam as JSON lines (`bridge.mjs`).
- `./run.sh [outdir]` runs every engine and prints one JSON line each.

## MOGA documents on the native painter (tracers)

`moga/display-list.ts` reads a composition with MOGA's own core (compile, groups, keyframes, eases, tokens) and writes
one JSON frame of draw ops per line; `vello/src/bin/mogapaint.rs` paints them on the GPU. `moga/parity.sh <project>
<composition> <frames…>` renders the same frames with `moga still` (Chrome), with what the tracer does not cover yet
taken out, and prints PSNR and the share of pixels that differ. `NO_BLUR=1` takes motion and focus blur out of both sides, to check geometry alone. Text needs the stage's faces first:
`python3 moga/fonts.py /tmp/moga-fonts` (pip: fonttools, brotli).

| Tracer       | Covers                                                                                                                                                                                                                                                                                                                                               | Parity (sample-en, 3 frames each)                                                                                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 Shapes     | box (fill, radius, inside stroke, shadow), path (d, kinds, stroke, draw/drawStart), clip box, x/y/rotate/scale/opacity, grounds                                                                                                                                                                                                                      | 16 compositions ≥ 45 dB, ≤ 0.01 % pixels off by > 32 (1 px tolerance)                                                                                                                            |
| 2 Text       | Parley layout with the stage's own faces (moga/fonts.py unpacks them, unicode-range kept), Google Sans Flex weights, CJK fallback, align, wrap, letter-spacing, space collapsing, split units (char: opacity/y/scale/fontWeight), typed/caret/hold, cadenced typing, synthetic bold                                                                  | 41 compositions (sample, sample-en), 121 frames: median 43 dB, 90 % ≥ 35 dB, ≤ 0.2 % pixels off by > 32 but one blurred-scene frame; the rest is glyph anti-aliasing                             |
| 3 Groups     | groups as layers of their own (opacity, frame clip, grounds, z order, fixed elements), 2D transitions (fade, push, zoom, slide, cover, uncover, split, clock, iris, wipe mask, zoom-through, settled cube/flip), flat camera, nested compositions (fit, crop, own time, radius clip)                                                                 | transitions slideshow and showcase: 42–55 dB; moga-promo's nested panels 36 dB. Transition blur waits for tracer 5, cube/flip turning and lens cameras for tracer 4 (parity prints them as todo) |
| 4 Depth      | lens cameras: each element placed by its projection (position, size, roll, near fade), one stacking order by depth with fixed elements, front and shared groups, lines in depth as projected pieces; flat cameras (tracer 3); text and boxes on whole-pixel rows as Chrome paints them                                                               | examples/depth: 42–51 dB with focus blur (tracer 5)                                                                                                                                              |
| 5 Compositor | a filtered element or group is drawn by Vello on a texture of its own (its content's bounds plus the filter's reach), filtered by GPU passes (Gaussian, motion streak, perspective warp, contrast/brightness) and drawn back as an image: layer blur, focus blur, motion blur, shutter cameras, transition blur, blur swap, ink, cube and flip turns | slideshow transitions 37–51 dB (slide, zoom-through, cube, flip mid-turn), depth 42–51 dB, moga-promo 35–60 dB, motion-blurred type 40–57 dB                                                     |

m3e-shape (the component behind the Hub's motion poster) is drawn natively: its shapes' point tables go to the painter
once (a frame's `defs`), and each element sends only its morph, turn and size. The 1,340-shape poster matches Chrome at
43–47 dB.

## Frame times per scene

`moga/perf.ts <project> <composition>` times one composition three ways on a copy stripped of what the painter skips:
Chrome's stage page played one frame a requestAnimationFrame (preview; `HEADED=1` for a real window), `moga render`
with 1 and 3 workers (export), and the native pipe (display list, GPU paint and readback, and the same H.264 encode).
`moga/perf-all.sh` runs it over the scenes below. Mac mini M2 Pro, macOS 27.2.1; preview from a headed window (Metal,
a display above 60 Hz); headless Chrome there runs on SwiftShader.

| Scene                              | Native frame (list + paint) | Chrome preview play | Native export | Chrome export, 3 / 1 workers |
| ---------------------------------- | --------------------------- | ------------------- | ------------- | ---------------------------- |
| transitions slideshow 1920×1080    | 3.7 ms                      | 93 fps              | 7.4 ms        | 16.6 / 27.2 ms               |
| transitions showcase               | 1.5 ms                      | 144 fps             | 5.6 ms        | 15.5 / 20.6 ms               |
| depth (focus blur)                 | 3.2 ms                      | 116 fps             | 7.8 ms        | 16.4 / 27.3 ms               |
| moga-promo                         | 2.0 ms                      | 125 fps             | 6.4 ms        | 17.6 / 38.7 ms               |
| el-type-name-hold                  | 3.1 ms                      | 97 fps              | 7.0 ms        | 16.3 / 38.0 ms               |
| el-panel-taste                     | 1.7 ms                      | 142 fps             | 5.9 ms        | 15.8 / 37.4 ms               |
| M3e poster 1080×1350, 1,340 shapes | 6.6 ms                      | 30 fps              | 11.5 ms       | 33.4 / 64.6 ms               |

Depth was 39 ms natively at first: its 41 focus-blurred layers a frame each ran full-resolution Gaussians, were drawn by
a Vello render of their own and submitted on their own. Now a wide blur runs on the layer halved per axis to sigma ≤ 4
(as Skia does), drawn that small in the first place and kept small until the frame scales it back up, and all of a
depth's filtered layers share one atlas render and one submit: 39 → 19 → 11.7 → 7.8 ms. The filter passes then cost
about 6 ms, mostly per-pass setup: now their parameters share one uniform buffer, bind groups are kept, a batch runs in
one compute pass, and a blurred layer takes two passes (the first reads the atlas and premultiplies, the last writes
the output): 3.1 ms a frame (`MOGAPAINT_PROFILE=1`: atlas 1.2, filters 1.1, frame 1.3, readback 0.3).

## Images and video (Mac mini M2 Pro, 1920×1080)

|                                                                  | native paint | native export (with H.264) | Chrome export, 1 / 3 workers |
| ---------------------------------------------------------------- | ------------ | -------------------------- | ---------------------------- |
| promo, all 450 frames (4 pictures, app.webm)                     | 3.3 ms       | 7.4 ms                     | —                            |
| promo, frames 0–120 (postcard picture)                           | 2.2 ms       | 6.7 ms                     | 42.9 / 21.4 ms               |
| el-frame-long, 120 frames (studio-take.webm every frame, 60 fps) | 5.4 ms       | 10.3 ms                    | 40.6 / 25.9 ms               |

In el-frame-long about half the native frame (sceneMs 2.6 ms) is waiting for ffmpeg's next decoded frame.
`MOGAPAINT_PROFILE=1 node perf.ts …` adds the painter's stages to its output.
