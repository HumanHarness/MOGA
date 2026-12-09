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
taken out, and prints PSNR and the share of pixels that differ. Text needs the stage's faces first:
`python3 moga/fonts.py /tmp/moga-fonts` (pip: fonttools, brotli).

| Tracer   | Covers                                                                                                                                                                                                                                                                                 | Parity (sample-en, 3 frames each)                                                                                                                                                                |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 Shapes | box (fill, radius, inside stroke, shadow), path (d, kinds, stroke, draw/drawStart), clip box, x/y/rotate/scale/opacity, grounds                                                                                                                                                        | 16 compositions ≥ 45 dB, ≤ 0.01 % pixels off by > 32 (1 px tolerance)                                                                                                                            |
| 2 Text   | Parley layout with the stage's own faces (moga/fonts.py unpacks them, unicode-range kept), Google Sans Flex weights, CJK fallback, align, wrap, letter-spacing, space collapsing, split units (char: opacity/y/scale/fontWeight), typed/caret/hold, cadenced typing, synthetic bold    | 41 compositions (sample, sample-en), 121 frames: median 43 dB, 90 % ≥ 35 dB, ≤ 0.2 % pixels off by > 32 but one blurred-scene frame; the rest is glyph anti-aliasing                             |
| 3 Groups | groups as layers of their own (opacity, frame clip, grounds, z order, fixed elements), 2D transitions (fade, push, zoom, slide, cover, uncover, split, clock, iris, wipe mask, zoom-through, settled cube/flip), flat camera, nested compositions (fit, crop, own time, radius clip)   | transitions slideshow and showcase: 42–55 dB; moga-promo's nested panels 36 dB. Transition blur waits for tracer 5, cube/flip turning and lens cameras for tracer 4 (parity prints them as todo) |
| 4 Depth  | lens cameras: each element placed by its projection (position, size, roll, near fade), one stacking order by depth with fixed elements, front and shared groups, lines in depth as projected pieces; flat cameras (tracer 3); text and boxes on whole-pixel rows as Chrome paints them | examples/depth (6 frames): 37–43 dB with the lens's focus blur taken out of both. Focus blur waits for tracer 5; tilt and the cube/flip turn need a perspective warp (tracer 5's compositor)     |
