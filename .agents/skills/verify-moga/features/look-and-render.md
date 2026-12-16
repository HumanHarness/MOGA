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
- A transparent ground (a new composition's `meta.background: "transparent"`): a still PNG keeps the alpha, an MP4 is black there, a WebM or ProRes render keeps the alpha without `transparent`; the Studio preview shows its panel through.

## How to get to it (user POV)

An agent calls `still` / `preview` over MCP or the CLI after an edit. A person presses play or exports in the Studio, which calls the same operations over HTTP.

## Driving it with verify-moga

```bash
node cli/moga.ts still teaser 1 --project $RUN/project        # → out/stills/teaser/f00030.png
node cli/moga.ts preview teaser --from 0 --to 2 --project $RUN/project
```

```bash
node cli/moga.ts look teaser --t '[0.5, 2, 3.5]' --project $RUN/project   # → out/tmp/look/teaser-at-<hash>.jpg, a 2x2 grid
```

On the web: `pnpm test:web` (`test/web-boot.test.ts`, "look at several times in the tab") looks at two times of a composition with a code element and checks the grid's size and the code element's colour in each tile; "a model that calls look in the tab is shown the picture" checks the picture reaches the model.

Sparse timelines: run `node scripts/tests.ts render test/stage-load.test.ts`. Seek across one-frame text and shape elements in both directions, repeat a frame, and seek through the outgoing group’s fade. On the first paint, check the mounted elements and their order. Save a code parameter while changing the playhead, then move another element under it while paused and check both appear in order.

Preview resolution: `node scripts/tests.ts render test/stage-load.test.ts` exercises all sizes with real 2D and WebGL buffers, the same layer box, and full-size flat rendering. For the Studio journey, open a composition containing a canvas code layer, pick 1/2 and 1/16 in the quality menu, scrub, then reload the tab and verify the setting is kept. An export must still match Full.

Proof: the answer names the file, the file exists under `$RUN/project/out/`, and you looked at it. For a render, run the same preview twice and check `cached` > 0 the second time.

Browser export: run `node scripts/tests.ts web test/web-stage-isolation.test.ts`. The same three-second film is exported cold, again unchanged, then with its middle second edited. Count the stage’s actual captures and compare all decoded pixels and PTS against a fresh browser context. Changing the scale or replacing the source clip at the same path must repaint the affected frames. Set `MOGA_EXPORT_EVIDENCE` to a directory to keep the movies and per-frame hashes. The tab keeps up to 64 MiB or 8,192 losslessly compressed pictures in its current engine. Export rebuilds the sound track and encodes the movie each time. Animated images and image formats outside still JPEG, PNG and WebP are painted each time. Code, HTML, project components and visual inputs whose bytes cannot be identified use the regular paint path.

Animated preview keys: run `node scripts/tests.ts render test/frame-key-render.test.ts`. On a three-second, 30 fps composition with overlapping layers, change X on frame 45. Compare each pre-encode RGBA frame with a cold render. Only frame 45 and the middle baked second should change. A half-frame layer shutter also changes frame 46. Undo restores all 90 cached frames.

Baked preview: run `node scripts/tests.ts render test/bake-resolution.test.ts`. A parent composition can keyframe its nested element’s source time. Editing the sampled second of the child must rebake the parent second that shows it. Decode the edited parent segment and compare every frame with a bake from an empty segment and render-frame cache.

Desktop sparse bake: run `node scripts/tests.ts render test/bake-sparse.test.ts`. Bake a three-second overlapping
composition at 30 fps, repeat it, then change the X keyframes of a continuously visible layer so only frame 45 moves. The repeat keeps all three MP4s. The
edit reports one draw, 29 reused encoder inputs, one encode and two retained seconds. The test decodes each frame
and checks its PTS against an independent cold project on each backend. On a Mac, use the native capture helper to
exercise both WebKit and Chromium. The test also evicts intermediates, cancels an edit and interrupts native capture.

Preview playback and seek: run `node scripts/tests.ts render test/bake-consumption.test.ts`. The fixture combines
a video, image, text and a code layer whose colour identifies the frame and live detail. Check the pixels on forward,
reverse, repeated and cross-segment seeks, pause, an absent second, a delayed old index, eviction and rebaking under
a stationary playhead. In Studio run `test/bake-coverage.test.tsx` and `test/bake-settings.test.tsx`. Four confirmed
seconds and eight skipped in a sixteen-second wait show 4 / 16 s with one quarter of the track filled. Interrupt an
attempt, let its old reply arrive, and check only the retry publishes.

For the public project `kiko-promo-film@1.0.0`, open an isolated copy of `promo` and its `world` tab (476 frames at
30 fps). Bake seconds 0 and 4 at 1/4, then scrub to 4.5, 1.5, 0.4 and back to 4.5 twice. Expect a 480 × 270 baked
canvas on the published seconds and live content at 1.5. Repeat after switching to another resolution and returning.

Transparent ground: `new_composition clear`, add an element, then `still clear 1` (corner alpha 0), `render clear` (corner black) and `render clear --encode '{"codec":"vp9"}'` (corner alpha 0, `ffmpeg -c:v libvpx-vp9` to decode it with alpha); `test/ground-render.test.ts` does exactly this.

## Gotchas

- Frames are numbered from 0 at the composition's fps: t = 1 at 30 fps is `f00030`.
- `still` takes its times positionally (`still teaser 1 2.5`); `--times` is not a flag.
- The document model is changing from scenes to nested compositions (see `docs/decisions/document-model.md` once it lands): `--scene` flags go away. Update this file when it does.

## Studio export destination

In the local Windows or macOS Studio, export one composition and choose a folder outside the project. The queue details and green completion notice show the resulting file's absolute path. **Show in folder** selects that file. The notice stays until closed or another export completes. Queuing several videos asks for one folder. Cancel the picker and verify no new job or file appears.

Repeat with **Project → Pack project** and an item in the **Exports** panel. On the web, the same actions download files through the browser. The CLI still returns project-relative render paths by default.

Experimental lossless desktop preview on macOS: run `MOGA_CAPTURE_VIEWS=1 node bench/preview-frames/verify.mjs`.
It moves the end of a two-second animation in a 33-layer 1080p composition, scrubs while the new frames are missing,
and checks single-frame publication, delayed old reads, RAM after disk eviction, both resolution choices, and pixel hashes.
Toggle Settings → General → Frame-by-frame preview on macOS. The preference persists across launches. Run `studio/test/frame-preview-switch.test.tsx` in NSH headless macOS mode and `studio/test/bake-coverage.test.tsx` to check individual bar widths behind the playhead. The NSH controller journey in `studio/test/bake-settings.test.tsx` checks seek coalescing and noncontiguous gray ranges.
