# Look at a composition: still, sheet, preview, render

## Sub-features

- `look`: what an agent sees, one JPEG: a frame at `t`, a grid of the frames at a list of times (`t: [0.5, 11]`; a list sent as its JSON text, `"[0.5, 11]"`, is read as the list), or a grid over a stretch (`from`/`to`, `element`), each tile with its time and frame in a band under it. The same grid on the desktop (ffmpeg) and in the web version (a canvas, `web/src/sheet.ts`), with every element kind: code elements (their page sends its own picture in the tab), site parts, components, pictures and videos under `media/`. In the tab a model that calls `look` is sent the picture, as MCP sends it on the desktop.
- `still <composition> <t…>`: PNG frames at given times (seconds, `"80f"`, `"4b"`), `--theme light|dark`, `--lang`.
- Open a fresh copy of `examples/tobs` through MCP with `moga-gpu` built. Check `still`, `look` and a `run`
  containing `look` on the converted `teaser` composition. Its 0.x JSON assets stay in `archive/json/assets`.
- `sheet`: a contact sheet of the whole composition.
- `preview --from --to`: a small MP4 of a stretch plus a strip of frames.
- `render`: the full frame-exact MP4; `background: true` over HTTP/MCP, then `jobs` / `cancel`.
- On a Mac with hardware HEVC, render the same 4K TSX composition with `encode: { codec: "h265", colour: "pq" }`
  and again with `prioritizeSpeed: true` in `encode`. Check both MP4s with ffprobe for Main 10, PQ, the same frame count,
  presentation times and light levels. Compare fine detail against stills. The second export may trade quality for speed.
- Preview header → Quality → Resolution: Full, 1/2, 1/4, 1/8 or 1/16 (width and height). It lowers live code drawing buffers and the baked preview, not the edit/selection coordinates or export. Code layers size buffers from `MOGA_CODE.width` and `height`, keep CSS sizing separate, and can read `logicalWidth` / `logicalHeight` for layout. A page with its own hardcoded buffer sizes is not automatically rewritten; choose Full if a page assumes pixel and layout coordinates are the same.
- The frame cache: a second render or preview reuses unchanged frames (`cached` in the answer).
- The sound: `render` with `encode: { audioCodec: "none" }` writes no sound track, `{ codec: "prores", audioCodec: "pcm" }` 24-bit PCM in the .mov, `{ audio: 256 }` AAC at 256 kbps (ffprobe the file). `export_sound <composition> --format flac --depth 16 --rate 44100` writes the mix alone; `test/export-sound.test.ts` checks every format. In the Studio: Export → 导出类型 声音 → pick WAV, FLAC, M4A, MP3 or Opus, and the video's 高级 → 音频编码.
- A transparent ground (a new composition's `meta.background: "transparent"`): a still PNG keeps the alpha, an MP4 is black there, a WebM or ProRes render keeps the alpha without `transparent`; the Studio preview shows its panel through.

## How to get to it (user POV)

An agent calls `still` / `preview` over MCP or the CLI after an edit. A person presses play or exports in the Studio, which calls the same operations over HTTP.

## Driving it with verify-moga

In the native Studio, pause a composition with two different videos visible. Drag the playhead
far ahead and quickly back, then release it between key frames. Without playing or moving
the pointer again, check that both videos settle on the frame at the playhead. Compare the
pictures with a still at that frame. Repeat across a cut to a new clip. The time readout
alone can advance while the preview still holds an earlier picture.

```bash
node cli/moga.ts still teaser 1 --project $RUN/project        # → out/stills/teaser/f00030.png
node cli/moga.ts preview teaser --from 0 --to 2 --project $RUN/project
```

```bash
node cli/moga.ts look teaser --t '[0.5, 2, 3.5]' --project $RUN/project   # → out/tmp/look/teaser-at-<hash>.jpg, a 2x2 grid
```

On the web: `pnpm test:web` (`test/web-boot.test.ts`, "look at several times in the tab") looks at two times of a composition with a code element and checks the grid's size and the code element's colour in each tile; "a model that calls look in the tab is shown the picture" checks the picture reaches the model.

Card shadows (#1941). Read `search { ref: "skill:elements" }` on local MCP and `read_spec` on Hub MCP. Put the card example on a light ground beside a clipped Row and Column with the same `boxShadow`. Use `still` at 0 and MCP `look` at 0, 0.5 and 1 second. Check the soft shadow below each card and the dark inner rim along the top. Remove the attribute and check the layout stays put. Run `cargo test --release --manifest-path engine/Cargo.toml --test box_shadow` for transparent fills, layer opacity, shadow order, spread, transforms and nested clipping.

Fill rules, rounded clips and anchor points (#1946). Open `search { ref: "skill:elements" }` over local MCP. Put the `frame` group from “Fills, rounded clips and anchor points” on black at 640 × 360 and call `look` at frame 0. Check the hole, rounded left corners and red bar starting at (220, 100). Omit `fillRule`, `radius`, `anchorX` and `anchorY` and compare with the white square and centred bar. Verify the same example in Hub MCP `read_spec`. Run `cargo test --release --manifest-path engine/Cargo.toml --test fill_clip_anchor` for pixels, picking, bounds, layout and incompatible attributes.

Shape strokes: open `search { ref: "skill:elements" }` over local MCP and put its dashed `route` path in a 30 fps composition on a dark background. Call `look` at `[0, 0.5, 1]`. The dashes move half a cycle and return. Run `cargo test --manifest-path engine/Cargo.toml --release --test stroke_styles` for pixel checks on shared paths, sharp corners and cap styles.

For path trimming (#1943), render the two shapes in “Trim a path” from `skills/elements/SKILL.md` with `still` at frame 0 on black (640 × 360). The arc runs from twelve to three. Remove `trimOffset` and it runs from three to six. Set `trimEnd={0.8}` on the curve and it disappears. Check the Hub MCP `read_spec` examples and run `cargo test --manifest-path engine/Cargo.toml --release --test trim` for direction, parameter, offsets, dashes and taper.

For tapered strokes, render the pen example in `skills/elements/SKILL.md` on black at frame 0 with `still`. Compare it with the same path without `taper`. Check that the tips narrow to points and the middle stays 18 px thick. Run `cargo test --manifest-path engine/Cargo.toml --test taper` for Trim, shared outlines and unchanged uniform strokes.

Text on a changing path (#1935). Use a project font and a horizontal path starting at x=20 that grows from 200 to 400 pixels in one second. Draw two left-aligned copies of `red and blue` with `marks={[{text:"red",color:"#f00"},{text:"blue",color:"#00f"}]}`. Compare stills at 0 and 1 second. With `pathOffset="50px"` the start stays at x=70. With `pathOffset={0.25}` it moves to x=120. Check both colours and that `baselineShift={8}` moves down on a rightward path and left on a downward one. Run `cargo test --manifest-path engine/Cargo.toml --test text_path` for glyphs, outlines, selection bounds and UTF-8 with `typed`.

Particle forces (#1939). Read the particle controls with Hub MCP `read_spec` and local `search { ref: "skill:elements" }`. On a copy of the fountain fixture, render stills at 0, 1, 2 and 3 seconds with the original settings, then add the three variance fractions and both forces. Seek back to 2 seconds. The changed spray should bend toward the target and repeat exactly. Run `cargo test --manifest-path engine/Cargo.toml -p moga-format --test particle_forces` for lifetimes, copy scales, acceleration and shuffled seeks.

Sparse timelines: run `node scripts/tests.ts render test/stage-load.test.ts`. Seek across one-frame text and shape elements in both directions, repeat a frame, and seek through the outgoing group’s fade. On the first paint, check the mounted elements and their order. Save a code parameter while changing the playhead, then move another element under it while paused and check both appear in order.

Preview resolution: `node scripts/tests.ts render test/stage-load.test.ts` exercises all sizes with real 2D and WebGL buffers, the same layer box, and full-size flat rendering. For the Studio journey, open a composition containing a canvas code layer, pick 1/2 and 1/16 in the quality menu, scrub, then reload the tab and verify the setting is kept. An export must still match Full.

Proof: the answer names the file, the file exists under `$RUN/project/out/`, and you looked at it. For a render, run the same preview twice and check `cached` > 0 the second time.

Browser export: run `node scripts/tests.ts web test/web-stage-isolation.test.ts`. The same three-second film is exported cold, again unchanged, then with its middle second edited. Count the stage’s actual captures and compare all decoded pixels and PTS against a fresh browser context. Changing the scale or replacing the source clip at the same path must repaint the affected frames. Set `MOGA_EXPORT_EVIDENCE` to a directory to keep the movies and per-frame hashes. The tab keeps up to 64 MiB or 8,192 losslessly compressed pictures in its current engine. Export rebuilds the sound track and encodes the movie each time. Animated images and image formats outside still JPEG, PNG and WebP are painted each time. Code, HTML, project components and visual inputs whose bytes cannot be identified use the regular paint path.

For engine diagnostics, read `search { ref: "skill:elements" }` on local MCP and `read_spec` on Hub MCP. Check the position example with `moga-gpu --source film.tsx --check`. Moving `out` outside `path` should suggest `path.out`. Run `cargo test --manifest-path engine/Cargo.toml --release --test cli_diagnostics` for fontless and project-font pixels, frame ranges, conflicting inputs and the Linux adapter error. Run `cargo test --manifest-path engine/format/Cargo.toml --test diagnostics` for tag suggestions and keyframe fields.

For TSX frame times, run `pnpm test:format` and render the three-second example from [#1928](https://github.com/HumanHarness/MOGA/issues/1928) with `moga-gpu --source r.tsx --out frames`. At 30 fps the box appears on frame 30, reaches x = 100 on frame 60 and disappears on frame 75. Replace `start="30f" duration="45f"` with `start={1} duration={1.5}` and `at:"30f"` with `at:1`. Render to a second directory and compare all 90 PNGs. They should match byte for byte.

Also check a fractional second boundary at 30 fps. With a group starting at `"3f"` and a text element inside it starting at `"6f"` for `"6f"`, the text first appears on frame 9. A held key at `"2f"` switches on frame 11. Frame 14 is the last visible frame and frame 15 is empty. The format tests exercise these boundaries at every integer frame rate from 1 to 120 and at 12.5, 23.976, 29.5, 29.97, 47.952, 59.94 and 119.88 fps.

Animated preview keys: run `node scripts/tests.ts render test/frame-key-render.test.ts`. On a three-second, 30 fps composition with overlapping layers, change X on frame 45. Compare each pre-encode RGBA frame with a cold render. Only frame 45 and the middle baked second should change. A half-frame layer shutter also changes frame 46. Undo restores all 90 cached frames.

Transparent ground: `new_composition clear`, add an element, then `still clear 1` (corner alpha 0), `render clear` (corner black) and `render clear --encode '{"codec":"vp9"}'` (corner alpha 0, `ffmpeg -c:v libvpx-vp9` to decode it with alpha); `test/ground-render.test.ts` does exactly this.

To check text reveal in a Row, use a project font and a different colour for each word. Key the middle `Text` from `reveal={0}` to `1` over one second. Call MCP `look` at `[0, 0.5, 1]`. Compare the first frame with the word removed and the last with `reveal` omitted. In between, the visible part must stop before the next word, which moves as the middle word opens. Run `cargo test --manifest-path engine/Cargo.toml --test text_reveal` for the pixel checks.

For layer blends and colour keys (#1947), call `search {ref:"skill:elements"}` over local MCP and `read_spec` on the Hub. Render the red-to-blue fill example with `still` at 0.5 seconds. Check the default midpoint (#800080), Oklab (#8c53a2) and LCH (#f50086) within two codes. Run `cargo test --manifest-path engine/Cargo.toml --test blending --test colour_glyphs` for overlay and soft light on groups and individual elements, masks, and project fonts. With each fixture as Fixture Emoji in fonts/fonts.css, check that `still` on 😀 reports the unsupported format once for CBDT and OpenType-SVG and draws COLR without a warning.

Gradient paints: render the TSX example in the gradient pixel test (`engine/src/gpu.rs`) with the stage fonts at frames 0, 15 and 30. The two straight strokes run red to blue along their lengths, the text changes colour across the whole word, and the rectangle keeps its green-to-yellow border while its fill changes. Run `cargo test --manifest-path engine/Cargo.toml --workspace --lib gradient` for the pixel and keyframe checks.

For repeated copies, use the Repeat example in Hub MCP `read_spec` in a 640 × 360 composition at 30 fps. Check `search { ref: "skill:elements" }` and `lint` over local MCP. Call `look` at `[0, 0.3, 0.5, 1]` and compare the 0.3 s tile with CLI `still` at frame 9. One tile appears at frame 0. At frame 9 the fourth has just started, turned 60° and smaller and fainter than the first. The first reaches the bottom at 0.5 s and returns at 1 s. Run `cargo test --manifest-path engine/format/Cargo.toml repeat::tests` for both loop modes and delayed windows.

For an element following a Path, render `engine/fixture/source/motion-path.tsx` at frames 0, 30 and 60. The box
centres on (20, 180), near (300, 97) and on (600, 180). Seek back to frame 30 and compare it pixel for pixel.
Run `cargo test --manifest-path engine/Cargo.toml --test motion_path` for transforms, timing and invalid references.

For particle copies, run `cargo test --manifest-path engine/Cargo.toml --test particle_life --test wind`. A falling rectangle turns, shrinks and fades by its own age. At 30 fps and a 180° shutter, 120 px/s produces one 2 px trail. A stationary copy keeps its angle. Seek backward across a gust and check the same velocity and position.

Row and Column transitions: run `cargo test --release --manifest-path engine/Cargo.toml --test layout_transitions`. Render the cards at frames 29, 30, 36, 42, 60, 66 and 72. The white card appears at 30 and disappears at 60. The cyan card starts moving on each change and reaches the new position twelve frames later. Compare the pixels after seeking out of order. Hub MCP `read_spec` describes the TSX `transition` attribute.

Motion blur (#1942). In a 640 × 360 composition at 30 fps on black, use the rotating bar from the motion spec. Compare `still` at frame 30 with and without `motionBlur={180}`. The ends soften above and below the bar while the centre stays sharp. Replace rotation with `scale={(t) => 1 + 6 * (t - 1)}`, then apply the same expression to camera zoom instead with `shutter={180}`. Both soften the left and right edges. Check that `motionBlurOff` restores the sharp bar. Run `cargo test --manifest-path engine/Cargo.toml --test motion_blur` for pixel checks including a camera tracking a particle in wind and the 300 px limit.

### Picture effects on text

Use a copy with a centred `<Text id="title" text="Sunrise" x={480} y={270} size={104} />` in a 960 × 540
`compositions/layers.tsx`. Run `nsh test --target web test/text-effects.test.tsx` in `studio/` with the isolated Host on port 8790.
Add Blur with the wand and key its radius. Undo twice and try the target in
the palette, a drop on the row, the timeline lane and the glyphs in the preview. Drop a second card on the same
glyphs. Check one layer still draws one editable text through both effects. Compare `export_frame` with the
preview at zero and positive radius. Run `node formal/text-effects/check.mjs` and
`SEED=2308 STEPS=60 node --import ./test/home.ts --test test/text-effects-monkey.test.ts` for the chain and history.

## Gotchas

- Frames are numbered from 0 at the composition's fps: t = 1 at 30 fps is `f00030`.
- `still` takes its times positionally (`still teaser 1 2.5`); `--times` is not a flag.
- The document model is changing from scenes to nested compositions (see `docs/decisions/document-model.md` once it lands): `--scene` flags go away. Update this file when it does.

## Studio export destination

In the local Windows or macOS Studio, export one composition and choose a folder outside the project. The queue details and green completion notice show the resulting file's absolute path. **Show in folder** selects that file. The notice stays until closed or another export completes. Queuing several videos asks for one folder. Cancel the picker and verify no new job or file appears.

Repeat with **Project → Pack project** and an item in the **Exports** panel. On the web, the same actions download files through the browser. The CLI still returns project-relative render paths by default.

## Local Studio playback with an Html layer

Run `moga serve` on an isolated TSX project with a video, an audible tone
and a moving opaque Html rectangle. Use a fresh browser profile and project
cache. Open the composition, wait for the stage to answer, seek forward and
immediately back to frame zero, then leave the pointer still. Check that the
video and rectangle both settle at frame zero. Play to the end and check the
last picture, both sound windows and the end event. Repeat with a pause
during startup. A superseded start must stay silent.

For the CEF page server also bake a frame and request that same frame on
a new preview texture with the disk cache disabled. Check the returned
pixels against the opaque fixture. A page with transparent content remains
valid. Run the ignored `the_page_server_hands_back_a_page_at_its_frame` test
in `engine/tests/outside_cef.rs` with CEF installed. Run `node formal/page-cache/check.mjs`
and `pnpm verify:stage` from the repository root for the bounded models.
