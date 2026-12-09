# Native render experiment

Research, not product code: can video frames be drawn without a browser, faster, from an HTML-like source whose
every property and keyframe a person can edit?

- `js/scene.mjs`: one heavy poster (1350 rounded rects + 8 lines of text, 1920x1080) as a pure function of the frame.
- `js/chrome-dom.mjs`, `js/node-canvas.mjs`, `js/takumi.mjs`, `vello/`: the same scene in Chrome (DOM + screenshot,
  Canvas2D), native Skia, Takumi and Vello on the GPU.
- `format/`: the prototype format (`sample.vf.xml`), its parser, property listing and write-back (`engine.mjs`), a
  parallel renderer (`render.mjs`) and the UI-to-pipeline seam as JSON lines (`bridge.mjs`).
- `./run.sh [outdir]` runs every engine and prints one JSON line each.
