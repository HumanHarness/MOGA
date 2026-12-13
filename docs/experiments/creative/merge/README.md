# Selective composition · #1277

A person should be able to combine the framing, camera motion, words and music of different directions, inspect what each needs, resolve conflicts and keep the result alongside every original.

Open index.html directly or serve this directory statically. Run `node check.mjs` here. No build, network, credentials, model or project needed.

1. Inspect the four source posters. Edit the sentence and press 拆解, or change the structured choices directly. The parser only accepts a list of A–D + 的 + 构图/运镜/文字/音乐, once each. It rejects unknown language and duplicate or missing choices. Edits invalidate the previous preview.
2. B uses a camera path relative to a rig absent from A. Bring the rig and its path, or use the framing direction's camera. C puts words on A's subject. Move the type into the free area or move the subject. The latter explicitly changes the chosen framing.
3. Preview the resolved result, scrub through the camera move, and optionally play the synthesized cue. Cancel discards the pending result. Create appends a separate direction with the requested and effective sources, decisions and dependency trace. Reopen saved directions during the same page visit.

## Scope

The fixture model borrows the fit-before-write principle from core/presets.ts and ops/tsx-presets.ts and the before/after review pattern from studio/features/turn-compare.tsx. Real presets describe typed ports on one layer. The rig, layout and audio requirements here are illustrative data, outside those port types. The prototype does not apply presets, parse real project graphs, resolve arbitrary dependencies, measure text bounds, render with MOGA, create a history entry or persist across reloads. One side per subject and caption serves as the collision test. Audio uses Web Audio on user request. Frame previews are original SVG illustrations. No AI interpretation is simulated.
