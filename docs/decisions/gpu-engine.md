# GPU engine

Date: 2026-12-11 · Status: prototype (on the `feature/wgpu` branch, not on main)

## Context

The stage is a web page. The Studio's preview, every render, the web version and the Hub's previews draw a frame with
Chromium or WebKit's DOM and CSS (`runtime/runtime.ts`). That gives MOGA three things for free: what an LLM writes well
(HTML, CSS, JSX components), text layout, and one picture in every browser. It also costs what #877 and the
`bench/studio-metal` trial measured: a WK page on a four-track 4K scene used about twice the CPU per frame of a native
Metal path, and its frames carry no presentation receipt.

The question asked: can MOGA draw its frames with its own wgpu engine instead, everywhere, including the web, and keep
what made HTML the right choice for code-to-video?

## What the prototype shows

`engine/` is one Rust crate on wgpu 29 (the version `nsh-gpu` 0.9 uses) with two targets:

- **Native**, no window: `moga-gpu` draws display lists to PNG (Vulkan, Metal or DX12; lavapipe on a machine with no
  GPU, so it keeps MOGA's headless rule).
- **Browser**: the same crate compiled to Wasm (`wasm-bindgen`, 3.2 MB, 1.0 MB gzipped) draws into a canvas over
  WebGPU.

At the time the document was still read by TypeScript: `engine/display-list.ts` (removed with the JSON format, #2420)
sampled a composition at a frame with the same core the stage used (`compile`, `groupsAt`, `layerProps`, `cameraProps`, `project`) and hands the engine a flat list of
boxes, paths, texts and pushes with every value resolved. The engine knows nothing of time, keyframes, springs or
tokens. This is the "paint" fold of the render plan (`render-graph.md`): one plan, a DOM backend and a GPU backend.

### The renderer is MOGA's own

An earlier version of the prototype drew with Vello. Vello is gone: its colours did not match the stage, and the
engine has to own every pixel. The renderer (`engine/src/gpu.rs`, `engine/src/shaders.wgsl`) is three small pipelines
and a present pass:

- **Boxes** are rounded rectangles drawn from a signed distance in the box's own space, so a rotated or scaled box
  keeps a one-pixel edge. A border is drawn inside the box, as CSS draws it.
- **Paths and glyphs** are flattened to line segments on the CPU (kurbo, 0.1 px tolerance; strokes expanded with
  round joins and caps) and each pixel of a path's bounds sums the exact area each segment covers (non-zero winding).
  This is analytic coverage like Skia's, which is why edges agree with Chromium's. Lyon tessellation with MSAA was the
  other plan; it gives 4 or 8 coverage levels per pixel where the browser has 256, and needs a resolve. Coverage costs
  a loop over the path's segments per pixel, so very long paths will need their segments binned into tiles.
- **Layers**: an opacity or a clip pushes an offscreen texture, drawn back over its parent with the clip's coverage.
- **The working texture is RGBA16F.** Every pass draws into 16-bit float textures; a present pass writes the frame out
  as 8-bit sRGB (or Display P3 or HDR). Blending defaults to linear light so light adds up and
  colours meet without dark fringes. A composition can [blend in sRGB](colour.md#blending) to match browser opacity.

Glyph outlines come from skrifa and are cached per font, glyph, size and variation. Colour glyphs (emoji) are not
drawn yet; they will be textures.

### Fonts

The engine draws with the faces the stage loads, read from the stylesheets `runtime/stage.html` lists: fontsource's
Roboto, Noto Sans SC, Noto Serif and JetBrains Mono, and Google Sans Flex from `runtime/m3e.css`. Each `@font-face` is
registered with its family, weight, style and unicode-range (`engine/fonts.ts`, Fontique's overrides), so a family
made of subsets is composed as a browser composes it, and only the subsets the frames use are loaded, as
the DOM stage did. These shipped faces are the default, so Chinese is drawn the same on every
machine. A family that no shipped face has is looked up among the device's own fonts (Core Text on macOS, DirectWrite
on Windows, fontconfig on Linux, through Fontique), with the project's language deciding which CJK forms a fallback
uses (简体, 繁體, 日本語). The browser build cannot reach device fonts, so there a device family falls back to the
shipped faces.

Every text's family list ends in Noto Sans SC and Noto Color Emoji, so a character the text's own face lacks (a
Chinese character in a Japanese face) is shaped, character by character, in the first face after it that has it. A
source drawn on its own finds the shipped faces above it, above the working folder, or above the engine's own binary.
A character no face has is drawn as the first face's box and said: `moga-gpu` prints `no face has …: drawn as boxes`,
a drawn or read-back frame answers `noGlyph`, and `still` returns it with the frame (#1735).

Text is laid out by Parley with the stage's `.layer.text` rules (line height 1.15, letter spacing −0.01em, no wrap
unless a width is set) and quantised as Blink lays text out: the first available font's ascent and descent are
rounded to whole pixels and the half leading above the baseline is floored, so a line of Chinese and Latin sits on
the browser's baseline whichever face each character comes from.

### Measured

Measured on 2026-12-11 in a cloud container with no GPU (lavapipe and SwiftShader, so pixels count and speed does
not). `film` is shapes and Google Sans Flex text with springs on scale, opacity, position and rotation; `zh` is a dark
panel with a bold Chinese title, a wrapped paragraph of Chinese and English, and a line in a device font:

| Comparison                                       | Frames                   | PSNR         | Pixels off by ≥ 12/255 |
| ------------------------------------------------ | ------------------------ | ------------ | ---------------------- |
| Stage (`moga still`, Chromium) vs engine, native | `film` 0, 6, 12 (shapes) | 57.4–60.5 dB | 0.02–0.03 %            |
| Stage vs engine, native, with text on screen     | `film` 24 … 119          | 44.5–47.0 dB | about 0.2 %            |
| Stage vs engine, native, Chinese                 | `zh` 0, 30, 89           | 39.6–42.4 dB | 0.3–0.5 %              |
| Engine native (Vulkan) vs engine Wasm (WebGPU)   | `film` 0, 60, 119        | 70.4–74.3 dB | 0 (worst 1/255)        |

What is left between the stage and the engine is anti-aliasing at glyph edges: the browser hints and positions glyphs
with FreeType, the engine draws unhinted outlines. Before the shipped faces were registered with their weights, `zh`
was at 20 dB, because the engine fell back to another Chinese face and the bold title came out regular. In the browser
build `zh` differs from native in the device-font line only, which the browser build draws with a shipped face.

On a real GPU (Mac mini, Apple M2 Pro, Metal, 1920×1080, 2026-12-11) a frame takes about 3 ms to draw and read
back, most of it the read back, and 0.1 ms (`film`) to 0.25 ms (`zh`) to turn into GPU primitives on the CPU; the
engine draws 280–400 frames per second with the machine busy with other work. Linear light costs nothing measurable.
Start-up is 9–13 ms, 260 ms the first time Metal compiles the pipelines. Against the stage on the same Mac: `film`
47.1–58.4 dB, `zh` 40.3–42.8 dB, the same as in the container.

**Same scene, same Mac.** On the 1,331-shape motion poster (`pnpm ui:heavy`'s project), on the Mac mini: the DOM
stage paints 21 frames a second in Chromium and 5.8 in WebKit (iPad profile). The engine, compiling the source itself
and presenting to a window with nothing read back (`moga-play`, on a generated poster of the same size: 1,331 shapes,
160,000 segments a frame), draws a frame in 3.1 ms median, 294 frames a second, about 14 times Chromium and 50 times
WebKit; with vsync it holds the display's 144 Hz with 3.3 ms of CPU a frame. Sampling the source costs 0.5 ms a
frame, compiling it 12–25 ms once.

On lavapipe (4 CPU cores) the engine draws `film` at 75 frames per second at 1920×1080 with the RGBA16F working
texture, 85 with an 8-bit one: the cost of 16-bit float blending on a CPU rasteriser, which a GPU does not pay the same
way. In SwiftShader the browser build plays at the display's rate with 0.4 ms of script per frame.

On a fallback adapter (SwiftShader: `isFallbackAdapter`, which wgpu reports as `DeviceType::Cpu`) the browser build
does not present to its canvas: Chromium draws and reads back WebGPU there correctly, but a canvas it presents to stays
blank and the adapter stops answering afterwards, so the web Studio's stage was blank on a machine with no GPU. There
`createEngine` takes the canvas's 2D context instead, and each shown frame is drawn into the renderer's own texture,
read back and put on the canvas (`engine/src/web.rs`, `Shown::Picture`). The texture is in CPU memory already, so the
read back costs a copy; on a GPU the canvas is presented as before.

Of the 1,701 elements and groups in `examples/*` (eight frames of every composition, as the prototype drew them), the engine draws 985 exactly. The rest, by first reason:

| Left out                                             | Count |
| ---------------------------------------------------- | ----: |
| component elements (project code, DOM)               |   317 |
| clip                                                 |    94 |
| typing or split text                                 |    83 |
| motion blur                                          |    68 |
| group ground                                         |    48 |
| transitions                                          |    36 |
| nested composition elements                          |    28 |
| a path drawn along its length (`draw`)               |    26 |
| pictures, video, code pages, depth of field, shadows |    13 |

Everything but the first row is a feature of the engine to write (clips, masks and blur are layers and passes; typing
and split text are glyph ranges; video is an imported texture, IOSurface natively and WebCodecs `VideoFrame` on the
web). The first row is the real question.

## Sharing a pass between sibling layers (#1483)

Each return to the parent can reload the whole parent attachment. When a leaf closes, the renderer already
knows its composite bounds including the transparent fringe. Consecutive normal opacity layers with equal
opacity can share a clear and a return when each new rectangle misses the whole preceding batch. Keep the
original composite quads in order. A parent draw, nested pass, effect, mask, clip, backdrop or picture breaks
the run. Only boxes and paths qualify. Moving a sampled picture can change which neighbouring pixels supply
its derivatives.

Limit a run to four layers, half the frame on either axis after rounding, and a bounding area at most three
times the sum of the composite areas. These limits bound the empty space we clear between shapes. Give the
shared surface its own size budget at this depth. Count the original sizes in the ordinary budget without
allocating them so an unrelated picture or filter keeps the same origin and texture size.
[Compare both paths](../ax/gpu.md#compare-sibling-batching) on the same composition.

## A frame in several submissions (#2467)

A frame can be any number of passes: particles that each need a layer cost about two, so tens of thousands of particles
are tens of thousands of passes (40,000 took 1.4 s on an RTX 3090). All of them used to be one submission, and Windows
resets the graphics driver when one keeps the GPU for about 2 s, which ends the preview or the export.

- **What a submission holds** (`engine/src/gpu/submissions.rs`): at most 128 passes and 2^30 reads, where a draw's reads
  are the pixels it covers times what its shader reads for each (a path's segments, a blur's taps, a motion blur's
  travel). Passes alone would miss the other way there: many large shapes, one over another, in a single pass. An author's
  shader cannot be known and counts as 64 a pixel. An ordinary frame is well within it and stays one submission.
- **Where it is cut**: between passes, or between two instances of one pass, whose rest goes on over what was drawn. The
  order is the same and the working texture keeps its half floats, so the pixels are the same to the bit (tested with a
  submission for nearly every instance).
- **How much waits** (`Flight`, #3026): drawing waits for the oldest submission when more than 1,024 passes are with the
  GPU. wgpu records each submission in a command pool of its own, two command buffers a pass, and never makes a pool
  smaller, while NVIDIA's driver holds about 31 KB of main memory for each buffer a pool ever had. A film that went
  through scenes of 6,500 passes a frame grew by 1.1 GB that way. Freeing the buffers, or giving the pool's memory back,
  at each reset did not help: only few and small pools do. For the same reason all pictures' mip chains are drawn in one
  submission.
- **What it does not do**: one instance is never divided, so one shape, blur or author's shader that alone takes 2 s
  can still lose the device. It does not make the frame faster either, and an
  export still gives up on a frame whose GPU work passes 5 s (15 s on a Mac, `gpu::PATIENCE`).
- **On Windows the preview draws on Vulkan, as exports do** (decided 2026-12-31, #3186; from 2026-12-24 it drew on D3D12,
  #2401, #1459). One API draws what is seen and what is exported, and one is looked after. NSH opens D3D12 first; the
  Studio's views name Vulkan (`GpuRenderer::preferred_backend`), and NSH hands their frames to the window without a
  copy on either. `moga-gpu` and `moga-play` draw on what wgpu picks there, also Vulkan. Where Vulkan cannot hand
  frames to the window (no driver for it on the window's GPU), NSH opens D3D12 and the preview draws there. The same
  packaged app on each, medians of ten starts and three plays of 60 s, with an RTX 3090:

  |                                             | Vulkan        | D3D12         |
  | ------------------------------------------- | ------------- | ------------- |
  | whole picture, an ordinary start            | 831 ms        | 862 ms        |
  | whole picture, the driver's own cache empty | 1639 ms       | 1106 ms       |
  | app CPU until then, an ordinary start       | 1.27 s        | 1.36 s        |
  | playing 1080p30 / 1080p60: frames skipped   | 0 / 0         | 0 / 0         |
  | app CPU over the play                       | 24.4 / 58.3 s | 24.5 / 56.6 s |
  | the process's video memory at its end       | 2.7 / 5.2 GB  | 2.4 / 4.7 GB  |

  A video film's preview is the engine's export picture to the pixel on Vulkan and within 1/255 on D3D12, both reading
  the same proxy. Fifteen minutes of play on Vulkan with 30 resizes, 10 minimises and 200 seeks did not stop. The price
  is the first start after a driver is installed or updated: its shaders are compiled one after another
  (`gpu/pipelines.rs` `on_threads`). D3D12's compiled shaders were kept in the MOGA home for a while (#1459); that went
  with the preview's move. AMD and Intel GPUs were not measured.

- **A lost device is an error, not a panic** (`gpu::LOST`). Vulkan reports it in a wait, where wgpu panics; D3D12 lets
  the wait succeed and reports it at the next submission. `gpu::wait`, which reading back and exporting go through, takes
  both. A frame asks when it begins and when it is submitted, and what the device refuses in between is caught too
  (`Renderer::draw_into`). The renderer then lets go of everything a refused frame can leave broken. Still a panic,
  inside wgpu: a loss in the instant between a frame's last submission and making the buffer it is read back into, or
  an export's first conversion; and running out of memory making a texture or buffer outside a frame.
  `moga-gpu` names the frame, and `--serve` answers and ends for any frame the device refused, so the next still starts
  an engine on a new device
  (`ops/engine-session.ts`).
- **What macOS stops is drawn again** (#3160). macOS ends a command buffer that hangs, after about 5 s, or faults, and
  can end others queued beside it, whichever app they are from. The device stays good, the picture is missing or partly
  drawn, and wgpu calls the work finished. `engine/vendor` has wgpu-hal count such buffers before it signals their
  submission, so whoever has waited for a picture can ask whether any was stopped (`gpu::stopped`). It cannot be done
  from outside: wgpu records a pass in command buffers of its own. Any stopped one spoils everything not yet handed on,
  as a picture or layer kept for later frames may be what was not drawn. So an export goes back to the first frame its
  encoder has not taken, lets go of what is kept on the GPU, and draws on (`Encoder::stretch`, `Renderer::recover`);
  a still or a cover is drawn again (`Renderer::whole`), and a page's picture is not kept on disk. A frame
  stopped three times in a row is an error that names it. The Studio's preview (#3172) keeps a frame before its GPU work
  has ended, so it looks before each draw instead of waiting: when any was stopped, every frame, picture and layer kept
  goes, and the frame is drawn anew. The disk tier's writer looks once it has a frame's pixels, and writes none that may
  be what was not drawn: its file would have shown the bad picture each time the project was opened. A paused view draws
  nothing by itself, so its ticker's thread watches the last draw's work and wakes it. From then on only the frame on
  the screen is drawn, no fills, until something is asked; stopped three times, the preview says so and stops drawing it.
- **A process has one GPU instance** (`gpu::instance` in `engine/src/gpu.rs`, #2580, #2842). The first look for GPUs on
  an instance makes Vulkan's loader free the drivers that found none, while opening a device, and naming anything on an
  open one, makes it walk the drivers of every instance in the process. Loaders before 1.4.345 (Ubuntu 26.04 has
  1.4.341) guard the two with different locks, so a second instance's first look ended the process with SIGSEGV while a
  device on the first was drawing: about 1 in 5 runs of the engine's export tests. `gpu::device` opens every device on
  the one instance, one at a time, so the first look is over before there is a device. An instance made elsewhere, as
  nsh-gpu makes the Studio's, is outside this.
- `moga-gpu --observe --json` says how many submissions each frame took (`work.submissions`).

## Pictures and video

Decoding is a seam with a backend per platform (`engine/src/media`), so the phone needs no ffmpeg process: AVFoundation
on macOS and iOS, MediaCodec on Android (not written yet), WebCodecs in the page on the web (the page hands frames in),
Media Foundation on Windows, and an ffmpeg process as the fallback on Linux. What is shared is the part that makes frames exact: which
frame of a clip a still shows is chosen in Rust from the clip's frame times (`still_frames`), by the rule ffmpeg's fps
filter uses and `ops/references.ts` gives the stage, so every backend shows the frame a render shows. A backend only
decodes frame _i_. `moga-media` checks one against ffmpeg's stills, frame by frame, forward and shuffled (seeking).

Pictures are decoded in Rust (`image`: PNG, JPEG, WebP) everywhere. On Apple a video frame is sampled as a Metal
texture made on the decoder's own IOSurface (`apple_surface.rs`, shared with the hardware encoder), with nothing
copied; elsewhere it is uploaded as bytes for now. wgpu 29 has no import for MediaCodec's `AHardwareBuffer`; Android
will need a Vulkan import through wgpu-hal or a copy a frame. Decisions, ownership and what is left for decoding,
preview and export are in [media.md](media.md).

A picture is drawn as a box is (fill, rounded corners, border) with the picture fitted inside its border as CSS
`object-fit` fits it, turned as the file says (a phone video stored on its side). Its data shares the boxes' storage
buffer: a fifth storage buffer is past what downlevel devices promise.

## The web

The engine runs in the browser as Wasm on WebGPU, which Chrome and Edge (113+), Safari 26 and Firefox (141+ on
Windows, 145+ on Apple silicon macOS) ship. Chrome on Android needs Android 12 and a Qualcomm or ARM GPU. The engine uses
storage buffers in its fragment shaders, so there is no WebGL fallback: a browser without WebGPU is told which ones have it. Native and web draw the
same pixels because they run the same code, which the DOM stage never promised across WebKit and Chromium.

The page compiles and samples the source in Wasm, as natively, and draws into the canvas's preferred format. On the
Mac mini (M2 Pro) the 1,331-shape poster plays at 194.6 fps in Chromium (5.05 ms of script per frame; the DOM stage
manages 21 fps) and at WebKit's 72 fps requestAnimationFrame cap (5.58 ms; the DOM stage manages 5.8 fps). Script
per frame is about twice the native CPU time (2.6 ms); caching segments that do not change between frames and Wasm
SIMD are where to take it next.

### The Studio's preview through the engine (built)

The preview is spoken to in messages (`studio/features/preview-stage.ts`:
`load`, `frame`, `play`, `tune`, `follow` …; it answers `hello`, `loaded`, `time`, `boxes`, `hit` …). The desktop
draws natively; the web version and the phone app open one page:

1. **`runtime/engine-stage.html`**: the Wasm build over WebGPU, in the same web view. It asks MOGA for the
   composition's engine source (`/api/engine-source?composition=…`: the converted TSX and every file it imports, by
   path, as `engine.loadFiles` reads them) and for its faces (the stage's and the packs' `fonts.css`, parsed in Wasm
   from the stylesheets the page fetches, so the web version needs nothing native). It answers `hello`, `loaded`,
   `time` and `ended`, and draws on `frame` and `play`.
2. **The Studio's choice** (Settings › General, "Preview with the MOGA engine (beta)", off by default, kept on the
   device as `moga.engine-preview`; built): with it on, an open composition is shown by the engine page
   (`stagePage` in `preview-stage.ts`). The page's `error` for a load (no WebGPU in the web view, a composition the
   converter cannot draw exactly, as an engine export says in `ops/engine-render.ts`) is no failure: that composition
   goes back to the DOM stage until another opens, and the reason is logged (`stage.engine-refused`). Assets,
   references, the web version and the phone app keep the DOM stage: there the app hands the stage its document, which
   the engine page does not take yet.
3. **Picking and following** (built): `boxes` and `hit` from the engine (`engine.boxes`, `engine.hit`), so selection,
   the outline and the on-canvas handles work over the engine's pixels. The engine page answers `follow` (and `boxes`
   after each frame, in each `time` while playing), `pick`, `hit` (a marquee or lasso, on a frame or a stretch),
   `drawn` and `near`, naming only the elements the Studio can pick (`pickable` in `ops/engine-preview.ts`: each
   scene's elements with their scene) and each by the box around its drawn corners. `solo` is drawn by the engine too
   (`setShown`: only what the elements named drew, inside what places them; the hidden left out; an adjustment left out
   grades nothing), and what it leaves out is not picked; `heard` names the elements whose sounds play. A source loaded
   again keeps all three. Not yet: picking a nested composition as a whole, and an
   element's text in `drawn`.
4. **Editing live**: `tune` sets a value on the compiled composition without compiling it again (the parameter's
   id), as dragging a slider needs at 60 fps; any other edit loads the source again. Built first, correct but slow:
   the engine page asks for the source again with the values tuned (`/api/engine-source?tune=`:
   each value in place of the element's own at every time, its motion gone), about a
   second each, converted into one `out/engine/<name>-tuned` folder and never kept; the frame shown stays until it
   lands, and tunes that come meanwhile are taken together. A tuned placing number (`x`, `y`, `rotate`, `scale`,
   `opacity`, `z`, `blur`), which the converter writes as the value itself, is instead set in the untuned source at
   the spans the engine reports as editable, every key of a keyed one, and compiled again in the page
   (`runtime/engine-tune.ts`): within a frame or two rather than a second. The engine keeps a load's spans and
   answers them by element and prop as a tune asks (`editable`; a tuned load, `tune: true`, keeps them), rather than
   all of them with every load: a composition keyed at every frame has hundreds of thousands, and answering them whole
   built a JSON tree of their own that set the Wasm memory's high mark (the 1,349-shape poster of `pnpm ui:heavy`:
   378 MB at its peak natively against 208 MB for the compile, 328 MB kept by the page's Wasm against 148 MB without).
5. **Sound, video and baked frames**: the media thread's decoders feed the engine's pictures; sound stays in the
   page's audio, timed by the engine's clock.
6. **The native surface on the desktop**, when the Wasm page measures slower than native by more than the frame
   budget on the Mac and on Windows: the same messages, drawn by `moga-gpu` into the window. Wasm first because it is
   one page for the desktop, the web version and the phone app, and the native route can replace it page for page.
   Built (#1499) as a GPU view (`studio/features/native-stage.tsx` `EngineView`, `studio/ext/moga-native/src/stage.rs`)
   that takes the page's messages through the same ref. Every other place the desktop Studio shows a stage draws with
   its own `EngineView` on the Studio's device (#1500): each version of a compare (`compare.tsx`: a TSX version by
   `tsx=…&version=`, a branch by `&branch=`, a composition still in JSON at an older version by
   `composition=…&version=`, converted from that version's files written out under `out/engine/versions/<id>/`,
   `ops/engine-history.ts` `versionProject`, its clips and pictures named by their absolute paths in the project, `convert.ts
   --files`, so the engine opens them as it opens the project's: through their preview copies), a Hub item before it is imported (`market-stage.tsx`:
   `package=…&item=…`, the item in its throwaway copy under the cache, `ops/market-source.ts`. A component
   opens as TSX once per theme, importing a pinned source package or using the same converter as `open_pack`.
   A component that builds its own DOM comes as an `<Html>` page) and the phone layout's stage (the preview's own). The web version
   and the phone app keep their pages: there the Studio hands the stage its document. Not yet natively: a compare's
   sound in the version grid, and the before side of one element alone (`unit`/`on`) for a version still in JSON,
   which shows that version whole. An asset's change is seen in the compositions that use it, not alone: an asset
   record is the old format's, archived when a project is converted.

Once every example passes frame by frame (item 4 below), the engine page becomes the default and the DOM stage goes.

## Components and code: the engine's own element format

The 317 component elements are not made to work. A component that builds its own DOM is not drawn by the engine, and
the engine grows no DOM compatibility for it. Instead the engine gets an element format of its own that AI writes well,
and existing components are rewritten into it, by AI, in bulk.

- **What AI writes looks like TSX with a subset of CSS.** Nodes (box, text, path, image, group) with flex layout and
  the CSS properties the engine draws. It compiles to the engine's own representation in memory (Rust types), which is
  what the engine evaluates and draws; AI never writes it.
- **What is not supported fails loudly.** The compiler names the property, the node and what to write instead, and a
  rendered frame comes back with every check, so an agent can see what it drew and fix it without a person. The
  rewrite of the existing components is that loop run over each one.
- **The Code layer.** A layer whose content is such a format file. It declares its parameters as a Blender geometry
  node group declares its interface: type, default, range, group (for the panel), and a stable id kept apart from the
  display name. The engine reads which ones vary and which can be keyframed, and shows those as tracks on the layer in the
  timeline. Keyframes are the AI's to set and the user's to adjust. Parameter ids are stable: when the AI edits the
  code, keyframes the user set on a parameter stay on it. Inside one layer the AI can write several nodes wired into
  a small node graph and expose only the parameters it chooses on the layer.
- **Errors and lint, in Rust.** The format's parser and lint are Rust, in the engine crate, so the same checks run
  natively, in Wasm and behind MCP. Every error names its line, column and parameter, and what was expected (a type,
  a range, a list of values). A misspelt name gets "did you mean `xxx`"; an unsupported construct gets the supported
  way to write it. Small slips (a missing unit, a colour in another notation) are fixed by lint, which says what it
  changed. Every error and fix is also written as structured JSON, so an agent reads them through MCP and fixes the
  code itself.
- **Parameter ids are stable, not permanent.** Stable means an id is never changed by accident; a parameter can still
  be deleted on purpose. The engine compares the parameter ids of the old and new version of a layer's code to tell
  what happened:
  - **Renamed:** only the display name changes; the id and its keyframes stay.
  - **Deleted:** the id is gone. If it had keyframes, the edit says first how many will be deleted, and it can be
    undone.
  - **Type changed:** keyframes are converted where the types allow it (a number to a length, say); otherwise the edit
    says which keyframes will be cleared.
  - **Lint warns** when an AI rewrite drops one id and adds another that looks like the same parameter (same name or
    type, the old one keyframed): the usual way keyframes would be lost by accident.
- **Effects as shader nodes.** What CSS filters and WebGL code layers do today becomes WGSL passes the engine runs
  between layers, nodes in the same graph.
- **Browser content through an outside renderer.** See [Browser content](#browser-content).

## Browser content: an outside renderer (accepted 2026-12-13; baked export built, live export on macOS, Linux and Windows built)

<a id="web-content-the-chromium-plugin"></a>
<a id="browser-content"></a>

HTML, CSS and JavaScript that a person or an agent writes are not translated. They stay a code element
([ADR 0010](0010-code-layers.md)), and Chromium draws it as an outside renderer.

- **Translation is for closed formats only.** `engine/convert.ts` can be complete because a MOGA 0.x project uses a
  closed set of elements and styles. SVG and Lottie are closed too. Arbitrary HTML/CSS/JS, three.js, canvas, GSAP and
  captured websites are not: no subset keeps every page's look.
- **The outside-renderer interface.** Each frame the engine hands the renderer:
  - the time `t`;
  - the size and scale;
  - its parameter values;
  - the colour space it wants;
  - a mode.

  The renderer returns one frame, its colour space, and whether it is the frame asked for. It either draws into a
  texture the engine gives it, or returns a shared GPU handle.
  - **Preview mode** has a deadline. A renderer that misses it returns its last frame, marked stale.
  - **Export mode** has none. The engine waits for frame `t`, exact.

- **The frame is a pixel layer**, like a picture or a video: it can be moved, graded, motion-blurred and placed in
  depth. It is read as tagged footage (sRGB or P3). Premultiplied alpha is undone in the page's own space, then the
  frame is decoded to linear light and blended like every layer ([colour](colour.md#blending)). What the page blended
  inside itself keeps the browser's look.
- **Chromium is the first outside renderer.** The same offscreen Chromium draws for preview and export, as OBS's browser
  source does, driven by the engine's time, each in a process of its own
  ([why](./processes.md#export-browser)).
  - Preview: each frame comes back as a GPU texture with no CPU copy: IOSurface on macOS, a shared D3D handle on
    Windows. Linux paints in software, headless, and each frame's pixels are uploaded.
  - Export: the same page at the same `t`, waited for. Its frames are kept as lossless frames (MOG2) by content
    hash ([Html frames kept](#html-frames-kept)).
- **Preview and export show the same pixels** because MOGA takes the page to `t`, using ADR 0010's seek, adapter and
  clock:
  - `requestAnimationFrame`, timers, `performance.now` and `Date` are virtual;
  - `Math.random` is seeded;
  - CSS and Web Animations are set to `t`, and videos seek to `t`;
  - GSAP, Lottie and three.js timelines seek;
  - Chromium's BeginFrame control decides when each frame is drawn.

  A preview may show a frame late or at a lower resolution, never a different frame.

- **What cannot be exact is said out loud.** Real timers that drive motion, unseeded random numbers, network loads
  while playing, and simulations that only step forward are flagged on import and by lint, each with how to write it
  exactly.
- **The web version** has no outside renderer and no cloud bake (VeReach, 2026-12-13). Where the browser has
  HTML-in-Canvas (Chrome, Edge) it draws the page itself, with the same virtual clock; elsewhere a composition with a
  live `<Html>` page is not drawn, and the user is told to use a recent Chrome or Edge or the desktop app.
  [web.md section 7a](web.md#html-in-canvas).
- **Rejected:**
  - baking only, with no live preview (kept as the export cache instead);
  - translating pages (lossy);
  - replaying Chromium's or Skia's paint operations as vectors (incomplete).
- **Built first: baked frames for old projects' own components** (VeReach, 2026-12-13). A component a project
  writes itself (`components/<tag>/`) that the converter does not translate becomes
  `<Html src="components/<tag>" w h frames="…/f{n}.png" />`. `engine/convert.ts` bakes its frames on the stage:
  the component alone in its own box, transparent, with only its own attributes moving. They go to
  `out/baked/<hash>/` (by the component's files and its attributes, so a bake is reused). The engine shows frame `n`
  of the element's own time as a picture, placed, faded and filmed in depth like any other. A kiko-agent the
  converter cannot draw whole (a rounded cube or an antenna) is baked too. 云窗 kumomado-launch: 94 components,
  about 25 min and 580 MB to bake on Linux; frames 518/1208/1898 go from 13.6/14.9/14.6 to 37.7/33.3/32.5 dB.
- <a id="html-frames-kept"></a>**Html frames kept** (Vain, 2026-12-14; built for desktop exports and the desktop's
  preview). A page is footage the engine cannot make cheaply: an export from the web version on an RTX 3090 (Chrome 159,
  2026-12-14) took 25–27 ms a 1080p frame with no page and 60–66 with one HTML-in-Canvas page, past a 33 ms frame
  at 30 fps.
  So every frame a page gives exactly is kept on disk, and the same frame asked again is read back instead of drawn.
  - **One element's frames, on their own**, as a clip's frames are, not baked into the film's seconds: an edit to
    anything else in the composition keeps them.
  - **Named by what decides the pixels**: every file in the page's folder (by content; hidden files, `node_modules`
    and `out/` left out) and the web domains the project lets its pages read from, its src, CSS size, scale, frame rate, frame, length, its `param:` values at that frame, the
    clock shim, the version of CEF, MOGA's own style sheets (`runtime/m3e.css` and the versions of the faces it
    ships, which a page may read without holding them), and the mode. A page's files edited name new frames; the old ones are never shown again and age out.
    A page that reads a file from outside its own folder is drawn and not kept: that file could change without a new
    name.
  - **An edit reaches a page that is open** (#2550). A browser kept open shows the files it was opened from, so when a
    page's files are others than it was opened with, it is closed and the next frame opens it again. The files are looked at again once a
    frame is drawn: one drawn while they changed is not kept, as nobody can say which files it shows.
  - **A preview takes an export's frame** of the same size (the same frame, waited for), never the other way round:
    a page may draw less in a preview (`moga.mode`).
  - **Not kept**: pages on the web (an http(s) src: they change without MOGA knowing); a page seen loading from the web, or doing
    what its clock does not reach ([frame-supply.md](frame-supply.md#pages)); a preview's late frames (only
    the frame asked for, `Got::Fresh`); a run of `--unexact`, which draws each frame twice to compare them.
  - **Where**: `out/baked/pages/<XXH3-128>.rgba.z`, MOG2 (`engine/src/baked.rs`), written off the drawing thread and
    renamed into place. At most 1 GiB (`PAGE_FRAME_BUDGET`, ops/disk-budget.ts), beside the rest of out/baked/;
    past it the frames used longest ago go first, down to four fifths. A frame read back counts as used.
  - **Drawing never waits for the disk**: at most 4 frames wait for the writer, and their copies are counted in the
    memory account. A frame past either limit is drawn and not kept, so it is drawn again the next time; an export
    says how many (`… kept, … skipped`). Its end waits for those already queued. A page baked ahead is there to be on
    disk, so a bake does wait for the writer (at most 2 s) and calls a frame baked only once it is written.
  - **Built in** `engine/src/outside/cache.rs`, around any outside renderer: `moga-gpu --outside cef --page-cache`
    (exports and stills) and `moga-gpu --pages … --page-cache` (the desktop's preview, server/pages.ts). An export
    fills it for the preview and for the next export.
  - **Measured** (2026-12-14, Linux, CEF painting in software, llvmpipe; engine/fixture/outside/film.tsx, 60 frames
    at 1280×720): drawn 72 ms a frame, read back 51–56 ms, the same bytes; 80 KiB a frame on disk. CEF starts
    at the first frame that is not kept, so not at all when every frame is. `outside_cef.rs` checks a second export
    reads all 30 frames back and an edit draws them again.
  - **On the web** (Vain, 2026-12-15) the same frames, by the same names, in `out/baked/pages/` of the tab's OPFS
    copy, under its tab budget. The engine names each frame a page asks for (`wants[].names`, from
    `crate::outside::frame_name`) once the host has told it each page folder's hash (`pageFolders`;
    ops/page-frames.ts hashes it the way `cache.rs` does). Before drawing a page with HTML-in-Canvas the preview reads
    the kept frame (`outsideKept`); a frame it draws is kept (`encodePage`, then a PUT to `/baked/pages/`). Built in
    runtime/engine-page-frames.ts.
  - **Baked whole while the preview rests** (Vain, 2026-12-15; built on the web). A page cannot keep up live, so
    every frame each `<Html>` element shows is drawn once and kept, and playing reads them back. When the preview
    stops (a pause, a seek, the end) the web asks the engine which page frames a stretch of 10 frames shows
    (`pageBake`: laid out only, named as an export names them), skips those kept (`/api/baked-kept`), and draws the
    rest one at a time with HTML-in-Canvas, under a key of its own so the shown page is not stepped away. It goes
    from the playhead to the end, then back from the playhead to the start, and waits while the preview plays or
    draws its own pages. Built in runtime/engine-page-bake.ts.
  - **The desktop bakes the same way**, through its page server: the same walk asks `moga-gpu --pages` with
    `"bake": true`, which draws each frame with CEF as an export does and keeps it (`--page-cache`), sending nothing
    back; playing reads the frames from their files (`outsideKept`) instead of asking CEF.
    `outside_cef.rs` checks a bake keeps each frame.
  - **The native preview asks ahead** (studio/ext/moga-native/src/pages.rs). Playing, it asks the page server for
    each page at the first eight film frames within 256 of the playhead that have neither its picture nor a kept
    picture of the whole, one ask at a time, and holds the answers in the memory ledger as the clips' read-ahead, at
    most an eighth of the budget. The page server draws each page's frames one after another and sends each as soon as
    it is drawn, so an ask's trip (48 of 65 ms on Windows, #2643) is paid once for several frames: with one frame an
    ask, a page quicker than the film was still late at every frame after an edit while it played. Each page goes ahead
    on its own (asked for whole film frames, one slow page kept every other at the playhead). A frame that would come
    when it is no longer on screen, going by how long the page took for the one before, is passed over, and not asked
    for again until the film comes round: the page would have to go back. An ask lasts half as long as its eight frames
    are shown for, so no page waits long for a slow one, and a seek, an edit or a stop ends it after the frame being
    drawn. Placements of one page go together, as
    they share a browser. Under pressure the farthest go first and the next frame's stays. A seek, an edit or another
    project drops them all. The page shows its last picture until the new one comes. Played from its kept frames a film
    asks for no page, and the page server ends its browser after 30 s without an ask, so the frame shown is asked for
    every 15 s of playing all the same: an edit finds the pages open. A page that lacks a picture is asked for again at once, as a page loads and draws only
    while it is asked. A frame is drawn without a page that is late, and is then not kept. A page that names no
    version (it reads the network or the clock) is asked for one frame ahead. A page whose folder is still being
    hashed at the load (a large video beside it) is drawn and not kept; the hash is asked for again until it comes,
    and frames are kept from then on, each only under the files the page server read. At rest, a frame gone from
    memory is looked for on disk before its pages are drawn again.
- **The first experiment, on the Mac (2026-12-13; M2 Pro, 1920×1080):**
  - **Setup.** CEF 158 (Chromium 158), windowless, with shared textures and external begin-frames. A shim makes
    `requestAnimationFrame`, `performance.now`, `Date` and `Math.random` virtual, and each begin-frame advances exactly
    one frame. The IOSurface from `OnAcceleratedPaint` is wrapped on the engine's Metal device, as
    `apple_surface.rs` does.
  - **Latency** (begin-frame to frame in an engine texture, GPU done): shared IOSurface 8.9 ms median and 9.5 ms p95;
    CPU `OnPaint` plus upload 10.2 / 11.6 ms. The wrap itself takes 0.35 ms. The rest is Chromium's own frame.
  - **Pacing.** A begin-frame sent within about 4 ms of the last paint is dropped about a quarter of the time. One
    resent too early advances the clock twice. `disable-frame-rate-limit` and `disable-gpu-vsync` unhook
    `requestAnimationFrame` from begin-frames, so they must not be set.
  - **Exact.** Two runs of t = 0..2 s at 30 fps gave 61 of 61 frames byte-identical, with no frame lost.
  - **Not the stage's pixels.** Against headless Chromium stills of the same page at the same t: about 26 dB overall
    and 45–49 dB on shapes (GPU against software raster). Canvas text drew heavier. So preview and export both come
    from the outside renderer. Stills baked by the stage are a stopgap.
  - **Interface.** The engine hands in t and a texture of its own, and the renderer fills it before it returns (late
    in a preview). CEF's surface is good only during its callback, from a small recycled pool, so it is sampled at once
    (it cannot be copied: no `COPY_SRC`). The renderer owns the pacing and checks a frame marker, so a skipped or
    doubled frame fails an export instead of passing as a wrong frame.
  - **Kept for reuse:** CEF in `~/code/.cache/cef/<version>/` (README: URL, sha256, `CEF_PATH`). Building the `cef`
    crate needs cmake and ninja, and a macOS bundle with its helper apps.
- **Not decided:** its place in the 1.0 list.
- **Built second: live pages in the engine, macOS** (`engine/src/outside/`, cargo feature `cef`). A `<Html>` whose
  `src` is an http(s) URL or an `.html` file of the project, with no `frames`, is an `Outside` item. Each frame the
  renderer asks `OutsideRenderer::frame(t, size, scale, params, mode)` to fill a texture of the element's size, then
  draws it as a picture. With no renderer it draws nothing, noted once. `moga-gpu --outside cef` turns it on.
  - **One CEF per process**, a browser per page (source, size and scale). CEF starts its processes as the engine's
    own executable (`outside::cef::subprocess` runs first in `main`), with the framework from `CEF_PATH`, so no app
    bundle is needed.
  - **The page is told its frame** (`__moga.goto(n, fps)`) and steps to it in its next animation frame, rather than
    one frame per begin-frame. So a resent begin-frame cannot advance the clock twice. An earlier frame seeks a page
    that has `window.seek` (it says so once ready) and reloads any other, which then steps again: drawn in reverse,
    `fixture/outside/seek.tsx` loads 0 times again, `film.tsx` 59.
  - **Every picture carries its frame.** The viewport is 4 CSS px taller than the element, and 16 cells there hold
    frame + 1. A paint is used only when its marker is the frame asked for. An export fails on a page that passes it
    or never reaches it (30 s), and a preview keeps the frame before.
    A page that reaches past its element gets no scrollbars: they would be in the picture, and the bottom one lies
    over the cells (#2416). A box inside the page that scrolls keeps its own.
  - **The fixture** (`engine/fixture/outside`, 1280×720) has a rAF particle loop, an inline tween timeline, a CSS
    animation, timers and text from `performance.now` and `Date`. Two exports of 0–2 s at 30 fps are byte-identical,
    60 of 60, and frames reached by skipping ahead (`--step 7`) are those of a full run. The check is
    `engine/tests/outside_cef.rs`, ignored by default and run by CI's `cef` job on Linux. moga-gpu draws and reads back about 15 ms a
    frame, the page included.
  - **Not yet:**
    - CEF in the desktop app is decided and built (2026-12-14, #1338, #1341): **carried in the app**. A first try
      downloaded it on first use (about 140–430 MB a platform), but a page then depended on a network, a CDN and a
      disk the app does not control, and the CEF version is fixed by the engine anyway, which only changes with the
      app. The person chose a larger app that always works. `scripts/engine-build.ts` puts CEF's runtime for the
      engine's CEF version (`ops/cef.ts` `cefRuntime`: CEF's minimal build, checked against a pinned SHA-1) in the
      engine archive's `cef/`: libcef stripped (1.4 GB to 272 MB on Linux), one locale, and on macOS the framework
      signed with the app's identity. The app's MOGA points `MOGA_CEF_PATH` at it. Linux and Windows link libcef,
      and a build with it cannot start without it, so the app carries `moga-gpu` and `moga-gpu-cef`, the latter
      started with that folder on the library path; macOS has one build with CEF, since it loads the framework by
      its path. Each app update downloads CEF again with the rest (the updater takes the whole app). If that folder
      is missing, the app's MOGA still downloads CEF into `<MOGA home>/cef/<version>` (`ensureCef`, an Effect
      program on `ops/download.ts`); `MOGA_CEF_MIRROR` names a copy of CEF's builds.
    - the page's colour space: CEF's offscreen picture is sRGB, so a Display P3 colour is clipped to sRGB. Chromium's
      `--force-color-profile` and `--force-raster-color-profile` change nothing there, and CEF has no colour space
      for it (#1236);
    - pages that use `vh` see the 4 marker pixels. The engine sets `--moga-width` and `--moga-height` to the element's
      size, so a page that must fill it exactly sizes itself by them (`fixture/outside/size.tsx`). Making the
      viewport itself the element's size with DevTools' `Emulation.setDeviceMetricsOverride` stops CEF painting
      the marker below it (#1236);
    - old projects' components hosted live instead of baked.
- **Built third: the live preview in moga-play** (`moga-play --outside cef`). Each frame the player asks every page
  for its frame with no wait (`Mode::Preview`), lets them draw together for half the frame interval
  (`OutsideRenderer::pump`), then takes what each gave. A page asked for frame n keeps working on it across player
  frames, and any picture it finishes in between lands in its texture.
  - **A page never holds the player up.** A page still loading, or late, keeps the picture it had (`Got::Stale`). One
    late but moving on shows the newest frame it finished (`Got::Behind`), never a frame from the future. Asking a page
    for the frame it is already working on does not start it again, so a slow `onFrame` promise still finishes.
  - **CEF's message pump waits on the display** under a window's event loop: one `do_message_loop_work` took about
    one refresh (6.9 ms at 144 Hz) in moga-play, against microseconds in moga-gpu. Pages are pumped together once a
    frame, not each in turn. Pumping each in turn held 4 pages at 17 frames/s; pumping them together lets the player
    run at 136.
  - **Measured** (2026-12-14, M2 Pro, a 144 Hz display, vsync, 8 s a run, at 1920×1080). "Fresh" counts the film's
    frames shown at their own time at some draw while due; the rest showed an earlier frame of the page.

    | film                                    | drawn/s | p95 frame | film frames fresh | per page                                          |
    | --------------------------------------- | ------- | --------- | ----------------- | ------------------------------------------------- |
    | `film.tsx` (one page at 1080p), 30 fps  | 108     | 13.9 ms   | 232/237, 28.3/s   |                                                   |
    | `film.tsx`, 60 fps                      | 79      | 13.9 ms   | 420/473, 51.3/s   |                                                   |
    | `live.tsx` (four 960×540 pages), 30 fps | 136     | 7.0 ms    | 20/236, 2.4/s     | params 230, seek 230, promise 64, video 68 of 236 |
    | `live.tsx`, 60 fps                      | 136     | 7.1 ms    | 0/471             | params 326, seek 363, promise 0, video 1 of 471   |
    | `promise.html` alone at 1080p, 30 fps   | 55      | 20.9 ms   | 86/237, 10.5/s    |                                                   |
    | `promise.html` alone, 60 fps            | 76      | 13.9 ms   | 0/473             |                                                   |

    A plain page keeps up at 30 fps and nearly at 60. A page that waits (an `onFrame` promise that draws an
    `ImageBitmap`, or a video seeked and waited for at each frame) takes 2 to 3 begin-frames a frame, about 50 ms. So
    it shows every second or third frame at 30 fps, and falls behind at 60.
- **Built: live pages in the Studio's engine preview** (#1235). The engine's Wasm build cannot run a browser, so its
  host draws the pages and hands them in. Nothing on the engine's side knows how (`engine/src/outside/handed.rs`):
  - **The engine's side.** A drawn frame answers `pages`: each `<Html>` it drew, with its key (`src#n`), time and frame,
    CSS size, scale, texture size, parameters, and `owed` (no frame for this time handed in yet). The host hands a
    frame back with the protocol's `outside` op: RGBA bytes, sRGB, straight alpha. In a browser, `handPage` takes an
    `ImageBitmap` and copies it on the GPU (`copyExternalImageToTexture`), so HTML-in-Canvas (web.md, 7a) feeds the
    same entry without reading anything back. The engine never waits: a page not handed in yet keeps its last frame,
    and one never handed in is drawn as nothing. An export or a read back can wait on `owed` as it waits on a clip's
    frames. The clock shim is `engine/src/outside/shim.js`, so a browser page can inject the same file CEF does.
  - **The page server** is `moga-gpu --pages <project>`: the CEF outside renderer in `Mode::Preview`, as moga-play
    uses it, in a process of its own, never in the Studio server's. Each request names the wanted pages and a budget.
    All the pages are asked and pumped together for the budget. Only frames that changed come back, with
    the frame number, or -1 for an older frame from a late page. It draws nothing itself, so it opens no GPU device: a
    page's picture goes from CEF straight into memory (`outside::Target::Pixels`; an export's goes into a texture),
    and on macOS CEF's IOSurface is read there. Until #2525 it had a device, only to copy each picture up and back.
  - **The relay** (`server/pages.ts`, `POST /api/pages`) starts one page server per project the first time a preview
    asks. It stops when the project closes or 30 seconds after the last outstanding request settles, matching
    the still engine's idle period. The next request starts a fresh relay with its own pipes. The disk cache
    survives this restart. The engine worker (`runtime/engine-serve.ts`) asks after each draw,
    one request at a time, and hands back what came. Playing never waits: it asks for the page's next frame, so the
    answer lands while the current frame shows. A still frame is drawn again when its pages land, and asks again
    while a page is loading.
  - **Measured** (2026-12-14, M2 Pro, `fixture/outside/page.html`, 30 fps, budget 12 ms, with the read back from the
    GPU that is gone since):

    | where                                                   | frames on time      | copy cost (per frame)                       |
    | ------------------------------------------------------- | ------------------- | ------------------------------------------- |
    | `--pages` alone, 640×360, two asks a frame              | 149/150             | read back 1.9 ms (p95 2.2)                  |
    | `--pages` alone, 1280×720                               | 144/150             | read back 2.3 ms (p95 2.5)                  |
    | `--pages` alone, 1920×1080                              | 144/150             | read back 2.5 ms (p95 2.7)                  |
    | the engine preview in Chromium, 1280×720, 5 s, two runs | 143/151 and 130/150 | relay round trip 28–33 ms, `outside` 0.6 ms |

    The relay's round trip includes the page's own drawing (the budget) and 3.7 MB over HTTP. It holds 30 fps at
    720p; at 1080p one round trip takes about 38 ms, so 30 fps shows some pages a frame late.

  - **Not yet:** the copy goes CPU → HTTP → `write_texture`. The zero-copy path is the desktop's native surface (1.0,
    item 6), where moga-play's IOSurface import applies. CEF is not packaged with the app yet: the Studio needs
    `CEF_PATH` and a moga-gpu built `--features cef` (`MOGA_GPU`, or `engine/target/release`). Without one, a page is
    drawn as nothing and the console says why once.
  - **The native desktop preview** (`studio/ext/moga-native/src/pages.rs`) asks the same relay as the engine worker:
    after each frame it draws with pages, one request at a time on a thread of its own, the next frame's pages while
    playing, the owed ones again (at most 100 times) while still. What comes is handed into its session (`outside`) and
    the frame drawn again. A frame with pages is not kept in its frame cache, since the page server keeps their frames.
    On D3D12, whose shaders are compiled at every start, the first frame's pages are asked for and its clips opened
    while the renderer is still being made on a thread of its own (`gpu::Making`); `loaded` is told once it can draw.
    A page the server cannot draw, or the server itself failing, is told as the engine page tells it (`unplayable`).
    One that failed before the last load and draws in it is told too (`playable`), which takes the Studio's notice away;
    so does showing another composition.
    The page server paints in software on Linux and Windows, so `<Html>` pages show on a machine with no GPU too.
- **Built: Linux** (#1234). CEF paints in software (`on_paint`) on Chromium's headless platform, with no display or
  GPU, and each frame's pixels are uploaded into a texture, then go through the same pass as an IOSurface. The fixtures
  export the same bytes twice. CI's `cef` job builds `--features cef` (the code macOS shares) and runs `outside_cef`.
  Windows takes the same software path (#1232): `on_paint`, with no shared D3D texture. Measured on BEAR-PC (RTX 3090,
  120 Hz, Vulkan) with moga-play `--outside cef --vsync`, a 1920×1080 film with one full-frame page, 10 s a run:
  - at 30 fps, 97–98% of page frames fresh (293/7, 294/6), median 8.3 ms, p95 16–19 ms;
  - at 60 fps, 87–97% fresh (580/17, 521/76, 581/16), median 8.4 ms, p95 16 ms;
  - no frame went unpresented, and no page errors.

  Software is enough for the page itself, not for WebGL in it. On Windows only WebGL uses the GPU (#2527): Chromium
  draws it there and copies it into the page, which it still paints in software. Measured in the desktop app on
  BEAR-PC with a 1920×1080 three.js page of 4 s, SwiftShader → RTX 3090, medians of three:
  - a heavy scene: 2.3 → 19.9 page pictures a second at 60 fps, 10.8 → 0.8 cores, and the export 111 → 12 s;
  - a light scene: 19.0 → 21.2 page pictures a second, 2.6 → 0.7 cores, and the export 14.1 → 10.2 s;
  - a page with no WebGL: the same pixels and speed, for 44 MB more memory and 12 MB of video memory.

  The page is painted in tiles of 1024 pixels, not Chromium's 256 (#3203): a blurred shadow is blurred anew for each tile
  it reaches. A 3840×2160 page of 24 moving boxes with wide shadows took 162 ms a frame at 256 and 90 ms at 1024, on 4
  cores of a Linux container; one with plain boxes, or with little that changes, took as long as before. At 2048 a page
  with a few small changes spread over it took 1.6 times as long.

  <a id="smaller-pages"></a>**A preview shown smaller has its pages painted smaller** (#3203), at a half or a quarter of
  their size (`scene::page_part`), and laid out as they are: DevTools' `Emulation.setDeviceMetricsOverride` keeps the
  page's own width, height and `devicePixelRatio` of 1, and scales what is painted. The same 4K page takes 92 ms a frame
  whole, 38 ms at a half and 14 ms at a quarter. A device scale factor under 1 is as fast and lays the page out anew on
  the larger pixels: a border of 1 px came out 4 px wide at a quarter, and boxes after it moved by up to 3 pixels of a
  960-pixel view. With the override, text of 24 to 220 px moved by at most 0.6 pixels of the view against the whole page
  scaled down, and thin lines fade as the export's do. A canvas keeps its own buffer, so a WebGL page saves less. The
  marker under a page is one row at a quarter, so a page whose height four does not divide is painted at a half.

  Compositing on the GPU too was slower for a page with no WebGL (15.5 against 7.5 ms a frame), took more memory and
  changed its pixels. The shared D3D11 texture (opened on wgpu's DX12 device) would save the CPU upload, and is left
  until a measurement needs it. Two exports on one GPU are the same bytes; another GPU may round WebGL differently. The fixtures export the same bytes twice there as well, pixel for pixel equal
  to Chromium 158 with the font pinned. Windows' generic `sans-serif` is Arial in CEF but Segoe UI in Chrome, so a page
  names its font.
  Two fixes came from it, and both platforms take them:
  - a paint that comes after a reload (going back in time) and before the new document loads is of the old document,
    and is not taken;
  - CSS animations run on the page's thread (`--disable-threaded-animation`). On the compositor's, one could still move
    between the shim's pause and the paint: under load, frame 0 of the fixture drew its spinner turned 3°.

- **Old projects' own components are drawn live** (`engine/convert.ts`). Tried on 2026-12-14 beside baking them with
  the DOM stage; since 2026-12-23 it is the only way, and nothing is baked (#2569). The converter writes `components/<tag>/index.html` beside the film. The page holds the
  component's module and `runtime/component-host.ts`, which calls `renderAt(t, props, ctx)` as the stage does. Each
  element becomes `<Html src="components/<tag>/index.html" w h param:…>` with no frames:
  - its props, typed at each frame as the stage types them, are keyed numbers (booleans as 0/1) and colours;
  - text, arrays and objects are written as JSON text;
  - text, an array or an object that changes, and a prop whose name is no identifier, go in one more parameter,
    `param:__steps`: JSON text with each value and the second it starts at. The page takes the one of its frame.

  An export with many pages closes a page's browser once it has gone 30 frames unasked. 104 open browsers ran
  Chromium out of shared images. A/B on the Mac (2026-12-14, M2 Pro), against the stage's own stills:

  | 云窗 kumomado-launch (104 elements, 2760 frames at 1080p60) | baked (stage stills)  | live (CEF)            |
  | ----------------------------------------------------------- | --------------------- | --------------------- |
  | PSNR at frames 518 / 1208 / 1898                            | 37.6 / 33.1 / 32.4 dB | 37.5 / 33.1 / 31.0 dB |
  | convert                                                     | 21.7 min (the bake)   | 3.4 s                 |
  | export (H.264, hardware)                                    | 38 s                  | 24.8 min              |
  | first export in all                                         | 22.4 min              | 24.8 min              |
  | disk                                                        | 615 MB of frames      | 1.2 MB of pages       |

  At first live gave 28.6 / 32.1 / 32.1 dB. The gap at 518 was a vertical offset: the component filled the page's
  viewport, 4 px taller than its element (the frame marker), so a centred component sat 2 px low. The host page now
  sizes itself by `--moga-height` (#1237), and 518 and 1208 are within 0.2 dB of baked, 0 px off. At 1898 the gap is
  the typed title (`km-type`) alone: the same page's pixels drawn as frames give 32.4 dB. Two causes are fixed:
  - the page was drawn at 1.0086 device px per CSS px, the scale the camera gives it. Text is laid out on the device
    pixel grid, so its lines sat up to a pixel off from the stage, which lays out at 1 and scales the picture. A page
    is now drawn at a whole scale, the nearest (1 to 4);
  - its texture was 91 rows for 90.78 of page, and the quad stretched all 91 over the element; it now takes the
    page's own extent.

  1898 went from 30.4 to 31.0 dB, still 1.4 dB behind baked. The rest is in the words still rising into place:
  measured word by word, the settled words of the live page sit 0.4–0.7 px above both the stage and the same page
  stepped from its first frame, as if a little further on, and the stage's title has 7% more ink than either. A
  full export (every frame) gives the same 30.7 dB as drawing 1898 alone, so it is not how the page is reached in the
  export. Not found yet. Live costs as much for the first export, and every export
  after that pays it again, where a bake is reused. So baked stays the default. kiko-promo-film draws no component as
  a page in either mode: the converter translates all of its components, so both conversions are the same file.

## The minimal core

The engine starts from the smallest set of things it draws, and everything else is written in the format itself.
AI's freedom is the point: at bottom everything is a path, so anything can be drawn procedurally, and effects are
nodes laid over it.

1. **The atoms are kinds of data, not draw calls** (revised after reading Caddis). A path is a geometric value that
   can be worked on: boolean operations, offset, trim and warp, all before anything is drawn. Text carries its layout
   result (each line, glyph and its position), so each character can be animated, and text can be turned into a path.
   Pictures and video are images; shaders make or change images. Fill and stroke are set where a value is drawn, in a
   `Draw` step, so one path can be drawn many times in different ways. A circle, a rectangle or an M3 shape is a
   standard library element written in the same language that outputs a path, with the same standing as an element an
   agent or a user writes. Custom elements break down, layer by layer, into these kinds, as React components end in
   `div` and `svg`. (The prototype's first path makers are `<Rect>`, `<Ellipse>`, `<Polygon>` and `<Star>`: each builds a curve from
   its parameters, cached by their values, and draws it with the same coverage shader as any path
   (`engine/fixture/source/stdlib.tsx`). Paths are values: `<Union>`, `<Intersect>`, `<Subtract>` and `<Xor>`
   combine their children's paths (each placed by its own x, y, rotate, scale), `offset` grows or shrinks any path
   with round corners, and `trimStart`/`trimEnd` cut it in either direction by length or by segment parameter
   ([path trimming](../motion-spec.md#trimming-paths-in-a-moga-tsx-composition)). The element that holds the result draws it with
   its `fill` and `stroke`, and the children's own colours are not used (`engine/fixture/source/paths.tsx`). Boolean
   operations and offsets run on flattened polygons through `i_overlay` (pure Rust, so the same in Wasm), cached by
   a hash of every value the result is made from; a frame of that fixture with an animated cut samples in 0.09 ms.
   Any other outline is `<Path d>` (SVG path data, parsed once when the source is compiled). Its `d` takes keyframes,
   as After Effects animates a path (#1788): every key is lifted to cubic segments, all keys must have the first one's
   structure (subpaths, anchors, closed or open; else `outline-keys`, pointing to `<Morph>`), and a frame between two
   keys moves each anchor and handle in a straight line by the arriving key's ease, cached like any other outline
   (`engine/format/src/eval/outline_keys.rs`). There is no built-in
   house shape: the M3 Expressive shapes are an ordinary component library of paths (`engine/library/m3e`,
   generated from the component's own code), imported like any component. A plain filled `<Rect>` is drawn by its
   signed distance, not as a path; that is the renderer's choice, not an element.)
   - **Morph is a path operation**, not a property of a shape: `<Morph progress>` turns its children, any outlines
     (path makers, `<Path>`, combiners, groups and placed components of them), into one another in order, 0 the first
     and n − 1 the last. Each contour is resampled by length, contours pair by size (a missing one grows from a
     point), and each is turned and started where its points travel least. The matching is kept for each set of
     shapes; a frame only blends points, and at a whole number the morph draws the child's own path
     (`engine/fixture/source/morph.tsx`). The poster's 1,331 shapes are 1,331 morphs between library components.
   - **Point sets** are a kind of their own: a list of points with attributes (position, size, rotation, colour, id).
     Particles, clones, scatters and connecting lines are built on them, and drawing a path at every point of a set is
     one instanced draw on the GPU. The prototype's first form is `<Repeat count columns gap>`: copies of its children on a
     grid, each reading its index as `i` in `(t, i) => …` (with `rand(i)` for a scatter that is the same every frame).
     Copies of one path share one set of segments, flattened once in the path's own units; the path shader places
     each copy by its matrix (`engine/fixture/source/field.tsx`: 3,520 stars; on the Mac mini (M2 Pro, Metal) 455 fps on screen with 1.8 ms
     of CPU per frame, and 6.8 ms to draw and read back a 1920 × 1080 frame).
   - **Containers** are built in: a group or a nested composition, with a time range (start, trim, speed), a blend
     mode, a mask (by alpha or luma, from any path or layer) and a transform. In the prototype `<Group>` takes `start`, `duration`,
     `speed` and `offset` (its children see `(t − start) · speed + offset`, and nothing draws outside its range),
     `blend` (normal, multiply, screen, add, as fixed-function GPU blend states; multiply is exact over an opaque
     backdrop) and `mask` (alpha, luma, inverse: its first child is the mask, drawn into a layer of its own, and the
     rest is drawn into the next and laid over through it) (`engine/fixture/source/containers.tsx`).
2. **Performance.** When one shape is drawn many times, the engine instances it on the GPU on its own. A path built
   procedurally every frame costs CPU to flatten, which the engine must keep in view (caching by shape, flattening on
   the GPU). A standard library element written in code is cached by the values of its parameters, not by
   its source text, so a thousand stars with three distinct sizes flatten three times.
3. **Imports are static**, at the top of a file, never a path built at run time. Lint draws the whole dependency graph
   without running anything, and a cycle is an error.
4. **What can be keyframed.** A value written on a standard library element can be keyframed as it is. A custom
   element shows only the parameters it declares, so the timeline does not fill with tracks nobody wants.

   In the prototype a component is a file: `export const params = { size: { type: "number", default: 80, min, max,
   group, id }, color: { type: "color", … } }` and `export default () => (<Group id="root">…</Group>)`, whose values
   may name a parameter (`w={size * 2.4}`, `fill={color}`, `rotate={t => t * spin}`). Another file places it after
   `import Badge from "./parts/badge.tsx"` as `<Badge id="b" size={[…keys…]} color="#c94f6d" />`: an instance takes
   a group's own attributes (place, time, blend, mask) and the declared parameters, each a fixed value, keys or an
   expression, and nothing else (did-you-mean on a slip). The compiler reads files through a callback, compiles each
   component once, names the file in diagnostics from it, and reports a cycle with its chain
   (`a.tsx → b.tsx → a.tsx`). Compiled alone, a component answers its parameters as JSON for the timeline
   (`engine/fixture/source/badges.tsx`, `parts/badge.tsx`).

5. **A value takes one of three forms**, and the editor treats each its own way: a fixed value (`r: 40`, dragged), a
   keyframe list (`r: [{ at: 0, value: 40 }, { at: 1, value: 80 }]`, keyed in the timeline), or an expression of `t`
   (`r: t => 40 + 10 * sin(t)`, shown but not dragged, like an After Effects expression). The
   prototype compiles all three; an expression may use `t`, `PI`, + - * / %, parentheses and `sin`, `cos`, `abs`,
   `min`, `max`, `floor`, `pow`, `sqrt`, `clamp`, `mix` (with or without `Math.`), and lint names anything else with a
   did-you-mean. This follows Blender's driver "simple expressions": a restricted syntax that never runs a script,
   compiled once to a small stack program (constants folded), and marked by whether it reads `t`. One that does not
   is the same at every time; lint says to write the number, and a cache can keep it.
   - **Keyframes follow Caddis's model**: four interpolations per key (hold, linear, smooth, bezier), three handle modes
     (auto, linked, broken), spatial curves for positions (the path between two keys is itself a curve that can be
     edited), and named easing presets. The prototype's `ease` names and `spring` become presets on top of that model.
6. **A frame depends only on `t`.** Nothing is kept from one frame to the next, so any time can be drawn on its own
   and preview and export agree. An effect that needs state across frames (particles, feedback) is a Solver node. A
   Solver has a fixed seed and a fixed step, and declares a warm-up time (how long it runs before its first visible
   frame). Moving back in time recomputes it from the start or from the nearest checkpoint, so a frame comes out the
   same whichever way the playhead arrived.

This is the starting point. Caddis has been read (point 1, the cache in point 2, the keyframe model in point 5), and
so have Blender, Unity, Unreal and Godot (the expression syntax in point 5, the Solver in point 6, the parameter
interface in the Code layer).

**AI edits the file; MCP shows what came of it.** The popular Blender MCP servers, the official one included, make
every change by running arbitrary Python, and their troubles come from that: security holes, timeouts on the main
thread, and mistakes from a hidden "current frame". Unity's and Unreal's tools keep splitting (Unreal's official
server has 830, found only through search). MOGA parses the source and never runs it, so none of that applies; MCP
reads back diagnostics, values and frames. Its value query is batched: several elements at several times in one
call (a Unity community server measured 30+ calls falling to 2 or 3 this way).

## The project is code

The project's only source is code, kept like a codebase: compositions, tracks, keyframes, nesting, the timeline,
media references and what is drawn are all written in one strict format. The engine compiles it in Rust, in the same process
that draws, to its own representation in memory: no JSON and no strings between the source and the GPU. That
representation can be written out as JSON for MCP and for debugging, and cached in a binary form, but nobody edits it.

- **A TSX subset, parsed for real.** The Rust side parses it with an existing TSX parser (oxc), lints it and compiles
  it. The engine runs no JavaScript: it knows the subset, and anything outside it is an error with the line, the
  column and the supported way to write it.
- **Two-way editing.** Everything declarative (compositions, tracks, keyframes, nesting, timing) is written as
  literals that can be written back. When the user drags a keyframe in the timeline, only that value's characters in
  the source change; formatting and comments stay. A value computed by a loop or a function cannot be dragged. That
  kind of procedural work goes in a Code layer, and is keyframed only through the parameters it declares.
- **Every call has a fixed id.** Elements, tracks, keyframes and parameters carry an `id` literal. Lint adds one where
  it is missing. Edits in either direction are found by id, not by position, so a timeline edit and a code edit can
  meet in the same file.

### How write-back finds the source: spans, not a reprint

The compiler keeps a source map next to what it compiles. For every value that can be edited it records the id of
its call, the path to the value (`card/opacity/keyframes/2/value`, say), and the byte span of the literal in the file
(oxc gives every node a span). A value that is not a literal is recorded as computed, with the span of the
expression, so the editor shows it and does not let it be dragged.

A timeline edit becomes a list of splices: the new literal printed in the source's own style, written over the old
span. Adding a keyframe inserts a literal after the last one in the same array. Deleting one removes its span and the
comma beside it. The file is never reprinted, so formatting, comments and the order of things stay as the author left
them. _(Changed 2026-12-12: every write of a TSX file is printed in one canonical layout, as `gofmt` does; comments and
the order of elements stay, the author's own layout does not. [Why](tsx-format.md#recommend).)_ After each edit the file is parsed again (cheap with oxc; to be measured on large projects), which refreshes
every span, so offsets never go stale. If the source changed since the map was made, the edit is applied by id to
the new parse; if the id is gone, the edit fails and says so.

### What is borrowed from anime.js (5.0.1)

- Each way of writing an animation is expanded when it is compiled into one chain of tweens, so the picture is a pure
  function of time: any frame can be drawn on its own, in any order.
- Springs are solved in closed form and expose only `bounce` and `duration`.
- Randomness takes a seed. `stagger` is a built-in node with a seed.
- Timeline positions keep anime.js's forms: `'<'`, `'<<+=250'` and labels.
- A Code layer's parameters go straight into the GPU's uniforms. A vector becomes x, y and z tracks.
- Not borrowed: guessing types and units at run time, a misspelt ease silently becoming linear, and starting from the
  current value when no start is written (which makes a frame depend on what came before it). Each of these is a lint
  error, or takes the default the parameter declares.

### How this relates to the timeline work on the current JSON

Today a project is JSON documents and operations edit them (`ops/`, the MCP and CLI surface). The timeline work on
`feat/timeline` builds operations and Studio views on that JSON. That work carries over: an operation already says
what changes by id ("move keyframe 2 of card.opacity to 1.2 s"), and that is the same thing a source edit needs. In
the code model an operation is applied through the source map as splices instead of as a JSON patch, and the Studio's
timeline reads the compiled representation plus the map. The operations, their ids and the timeline UI stay; what sits under
them changes. The new format is a breaking change, planned as MOGA 1.0.0: old projects are not read by the new
engine. A converter turns a project of today's JSON into the TSX format once, and checks its output by compiling it
and drawing the same frames.

## Export: the platform's hardware encoder

Export leaves ffmpeg on every platform that has a hardware encoder, which is every platform MOGA ships on, and the
only one a phone has (iOS cannot start ffmpeg). It is one seam, `engine/src/encode`, beside the decoding seam
(`engine/src/media`):

- The engine converts the working texture directly to the [encoder's planes](colour.md#in-and-out)
  (`encode/nv12.wgsl`, `encode/planes.wgsl`). The backend lends them (`Backend::planes`), encodes them
  (`submit`) and muxes the film (`finish`).
- **Apple** (`encode/apple.rs`, macOS and iOS) uses IOSurface-backed `CVPixelBuffer`s wrapped as wgpu textures
  on the engine's Metal device. VideoToolbox reads them in place for H.264, HEVC or ProRes and AVAssetWriter
  writes the film. For ProRes the engine queues the next draw behind the current conversion before it waits
  for that conversion (#1441). Metal keeps drawing while the CPU waits and submits the previous frame.
  H.264 and HEVC still submit each frame before starting the next draw. They saw no consistent gain and
  H.264 sometimes produced different pictures when fed on the new schedule.
  On Metal, wgpu 29 sleeps a millisecond between checks. A ProRes frame can finish in less time.
  A completion handler on a final, empty Metal command buffer wakes the export thread (#1481).
  This marker shares the conversion's submission but needs a separate encoder because wgpu forbids
  mixing raw and ordinary commands on one encoder. The wait still checks that submission through wgpu
  within the original five seconds. Only after it completes can VideoToolbox read that buffer.
  The engine hands back the previous pair of planes before borrowing another pair and drains the last frame
  at the end. Each of the eight buffers stays busy until VideoToolbox's callback because the encoder's hold
  on it shows in no retain count.
- **ffmpeg** (`encode/ffmpeg.rs`): reads the same planes back and pipes them to libx264/libx265. The fallback where no
  hardware backend exists yet, and the baseline: both get the same YUV, so a comparison measures only the encoders.
- **Sound beside the picture** (#3086): the encoders write the picture alone. While it is drawn, `moga-gpu --mix … -`
  mixes the film's sound to its standard output and ffmpeg reads it from there and encodes it into a file of its own
  (`ops/sound-mix.ts` encodeFilmSound, formal/export); in the end it is put beside the picture, both copied (`joinFilm`). One route for every system, codec and bitrate. The
  mix is never in a file: as a WAVE, whose sizes are 32-bit, it could be 3 h 6 min long at most, and AVAssetWriter and
  Media Foundation read their sound from one. The copy keeps the colour tags, HDR10's light levels, the timecode track and
  VP9's alpha. It costs, while the film is joined, a second copy of the picture on disk. AAC begins with a packet of
  padding that the MP4's edit list skips. Media Foundation ignores edit lists, so its readers have the sound 21 ms late,
  as in every film ffmpeg writes; a stream without that packet is in place there, but its first 21 ms lose their attack in
  every player.
- <a id="exports-kept"></a>**Exports that go on** (#3087; in the tab, [web.md](web.md#export-parts)): an encoder's file cannot be played until it is finished, so an export cut off in its
  fifth hour was five hours lost. The picture is written in parts (`moga-gpu --segments <dir>`): each ends at a keyframe
  once two minutes were worked on it, so a crash costs about that whatever the film is, and a film exported sooner
  is one part. A part is flushed to the disk, then named, then said to be made by a small JSON beside it; what no JSON
  vouches for does not count (`formal/export/Resume.tla`). `ops/export-run.ts` keeps them in a hidden folder beside the
  video, with a copy of the composition's files and the sound, encoded once for the whole film since one encoded in parts
  would click where they meet. The same `render` again draws only the frames no part has; then ffmpeg copies the parts one
  after another into the film. It goes on only with what the parts were made of: the same media (size and time), the same
  build of the engine, the same encoder on the same GPU. Every frame is drawn with the settings the project had when the
  export began, what its media was recorded in and its colour configuration too: `moga-gpu --settings` reads the copy. A
  changed composition, or other colours for its media, is a person's choice (`unfinished:
  "continue"` finishes it as it was, `"restart"` begins again). HDR's light levels are of the whole film: the brightest of
  its parts, stamped after the join. After each part the film's size is foreseen, and an export the disk has no room for
  stops then, not hours later. Left alone for 14 days, an unfinished export is removed.
- **Size, one encode** (#2238): a scale below 1 draws each frame at the film's size (`--size`,
  `Painter::paint_at`: the frame's matrix scaled, so outlines, strokes, blurs, text, pictures and pages are drawn at
  that size as they are for a scaled layer), and the browser's export asks `planes` at that size. The picture is encoded
  once: no libx264 resize, no second generation of loss.
- **Which sound** (`encode.audioCodec`, `export_sound`): an MP4 from the engine carries AAC or no sound
  (`audioCodec: "none"` skips the mix), at any bitrate. The sound alone (`export_sound`) is the same mix
  written by ffmpeg as WAV, FLAC, M4A, MP3 or Opus (`ops/sound-export.ts`), and in the browser by Mediabunny as WAV,
  M4A or Opus (`web/src/sound-export.ts`). The hardware backends' other codecs (ALAC and HE-AAC on Apple, MP3 and
  AC-3 in Media Foundation) are not offered yet.
- Next ([media.md](media.md#backlog-in-order)): `render` through this route, NVENC or Media Foundation on
  Windows (D3D12/Vulkan shared textures), MediaCodec on Android (an `AHardwareBuffer` imported into Vulkan), WebCodecs
  in the browser.
- Rate: `render`'s CRF maps to VideoToolbox's `Quality` (`apple::quality_for_crf`: Q = 1.077 − 0.021·CRF, equal VMAF with libx264; 18 → 0.70, 26 → 0.53; fitted in [media.md](media.md#backlog-in-order), item 3).

- On Apple hardware, `render` with `encode: { codec: "h265", prioritizeSpeed: true }` asks VideoToolbox to favour
  speed over picture quality (`moga-gpu --prioritize-speed`). This can lose fine detail and change file size even
  at the same CRF or target bitrate. It stays off for every preset, including draft, unless explicitly requested.
  An unsupported hint leaves the encoder at its default. Other codecs and backends ignore it.

Measured (`node engine/encode-compare.ts`, PSNR and SSIM over RGB against the engine's own PNGs, each video decoded
with the matrix it is tagged with), Mac mini M2 Pro, macOS 27.2, ffmpeg 9.1, 120 frames of 1080p30:

| film.tsx                                  | PSNR dB (worst) | SSIM    | kbps | frames/s (draw + encode) |
| ----------------------------------------- | --------------- | ------- | ---- | ------------------------ |
| today's step: RGB → ffmpeg libx264 CRF 18 | 48.10 (46.74)   | 0.99888 | 319  | 369 (encode only)        |
| NV12 → libx264 CRF 18                     | 48.26 (47.14)   | 0.99912 | 321  | 130 (read back)          |
| NV12 → VideoToolbox H.264, Quality 0.7    | 48.00 (46.83)   | 0.99881 | 386  | 149                      |
| NV12 → VideoToolbox HEVC, Quality 0.7     | 48.32 (47.45)   | 0.99882 | 317  | 150                      |
| NV12 → libx264 CRF 26                     | 45.04 (42.63)   | 0.99758 | 184  | 128                      |
| NV12 → VideoToolbox H.264, Quality 0.6    | 45.87 (44.46)   | 0.99795 | 271  | 161                      |
| NV12 → VideoToolbox H.264, Quality 0.5    | 40.38 (39.58)   | 0.99596 | 192  | 165                      |

On `field.tsx` (dense detail, ~50 Mbps) VideoToolbox H.264 at Quality 0.7 scores 30.28 dB / 0.939 at 49 Mbps against
29.18 dB / 0.920 at 55 Mbps for today's step, and HEVC 30.44 dB at 47 Mbps, at 156–166 frames/s. At final quality the
hardware encoder matches libx264; at draft (CRF 26 → Quality 0.6) it needs about 45% more bits for the same fidelity, since Quality's scale is coarse below 0.6 (0.5 loses 5 dB).
These are short fixtures; the mapping should be checked on the example films before `render` uses it.

## Open questions before any further step

- **Speed on real GPUs.** The numbers above come from CPU rasterisers. The next measurement is `moga-gpu` on Metal and
  the Wasm build in Safari and Chrome on the same Mac, against the WK stage, on the `bench/studio-metal` scenes.
- **Hinting.** Whether the engine should hint glyphs as FreeType does on Linux, or stay unhinted as macOS draws, decides
  how close Chinese can get to the stage on each OS.
- **The pixel oracle.** Frame keys and caches (`core/frame-keyer.ts`) describe pictures; a second backend needs the
  monkey's pixel oracle to run per backend.

## Parameters a person can tune in what an AI wrote (accepted, not built)

An AI writes an effect as TSX; a person tunes it without reading the code. Reference prototype (direction D, the
parameter panel at the centre): https://claude.ai/artifact/VBG3hdsTPGEBjC79DQhGWK

1. **Declared parameters.** When an AI writes an effect it declares its key numbers as parameters (type, default,
   range, group, a stable id) through the component `params` interface the format already has.
2. **Promote a literal.** The compiler lists the literal numbers in expressions and keyframes; a person promotes one to
   a parameter in one step.
3. **The panel is the interface.** The Studio shows only that set of parameters (sliders, swatches, curves). Each change
   is written back to the one value in the TSX it stands for, through the source spans (see "How write-back finds the
   source").
4. **No locks; every step can be undone.** A person and an AI edit the same file the way people share a document:
   anyone can change anything, and any edit, an AI's included, can be undone. Two light rules keep an AI from quietly
   undoing a person's tuning: the edit history already records who changed each value, and an AI rewriting an effect
   keeps the values a person changed unless asked to change them; and each AI edit carries a one-line note that names
   any value a person had changed, so the person sees at a glance whether to undo it.

Accepted from the prototype: keyframes are written as `kf(t)`. (`kf(t)` replaces the `[{ at, value }]` keys the engine
reads today; the converter follows.) The prototype's `locked` marker and "hand back to AI" action were dropped in
favour of point 4.

## Coverage against Caddis's ~180 nodes (accepted plan)

Each category is mapped in the prototype's notes page (link above). Roughly:

- **A third: `t` expressions and code.** Math, time, loops, transforms. No elements of their own.
- **A third: the TSX standard library.** Components built from the basic elements: shapes, shape operations, point
  sets, fields, text.
- **A third: built into the engine, done properly first.** Multi-pass blur, glow, lens blur, motion blur, colour
  management, video decode and encode, particle simulation, tracking, optical flow.

## Layout: a row that hugs what it holds (accepted, being built)

Seven of extract taste's components (pill headline, chat bubble, studio window, …) let the browser measure text and
set things side by side. The format had no layout: every place was a fixed number. Two references:

- **Figma auto layout**: a frame lays its children along one axis with a gap and padding; each axis of the frame is
  _hug_ (as small as its children plus padding), _fixed_ or _fill_ (a child takes the space left); min and max bound
  it. The frame itself draws a fill and corners, so a bubble is just a frame around a text.
- **Caddis**: the Text node outputs its measured `width`, `height` and `lineCount`, which drive other nodes (its own
  example: a rectangle sized to the text behind it). Its Layout node is a grid of tracks (shares, pixels, or driven by
  a measured size) whose gutters _collapse_ with a track that animates to zero, so neighbours slide over without a gap
  snapping shut. ([Text](https://caddis-docs.pages.dev/nodes/text), [Layout](https://caddis-docs.pages.dev/nodes/layout))

What MOGA takes, as basic building blocks:

1. **`<Row>` and `<Column>`** (built): children laid along one axis, `gap`, `padding` (`paddingX`, `paddingY`, or one
   side's: `paddingLeft` …), `justify` along the axis (start, center, end, or between, which parts them evenly across
   the room left; start by default) and `align` across it (center by default). `clip` with a radius clips to the round
   corners (CSS overflow: hidden with border-radius). The
   container hugs its children unless given `w`/`h`, and can draw `fill`, `stroke` and `radius` behind them, so a bubble
   is a Row around a Text. Each child is laid by its box before its own scale and turn (as CSS lays out before
   transforms), and keeps its `x`/`y` as a nudge from where it is laid. A child that takes the space left (Figma's
   fill) comes later, with a scene that needs it.
2. **Sizes are measured when the frame is drawn**: a Text's size comes from its laid-out glyphs at that frame, so a
   translated or edited text still fits, and a child whose width or opacity animates moves its neighbours every frame.
3. **Gaps collapse** (Caddis): a child as wide as zero takes its gap with it, so a pill growing from nothing parts the
   words smoothly.
4. **Bind to a measured size** (built): an expression reads `size("id").w` and `.h` (an element's laid-out size) and
   `.x`, `.y` (where its row or column lays it, from the row's centre), as Caddis wires Text.width, so anything (a Rect,
   a line, a character standing in a slot) follows a text that grows or is translated. Read in paint order: an
   element reads what was laid out before it this frame, 0 before that. Keyframes can be written inside an expression
   (`size("pill").x * [{ at: 0, value: 0 }, …]`) to compute with a value that changes over time.
5. **A counter** (built): a Text's `value` is written where its text says `{}`, rounded to `digits` places, so a
   progress ring's 0% → 100% is one keyframed number, not a hundred texts.

Not taken: grids with spanning cells, constraints solving, wrapping rows (later, if a scene needs them).

## Grade: an adjustment as an element (built)

`<Grade>` grades everything drawn before it in its container, as an After Effects adjustment layer and the old
`adjustment` element do: `exposure`, `contrast`, `saturation`, `temperature`, `tint`, a `.cube` `lut` taken `lutMix` of
the way, and its `opacity` mixing the graded picture over the untouched one. The maths is core/grade.ts's, step for step
(GRADE_GLSL), on display values; a frame checked against `gradePixel` matches within one 8-bit step. What it grades is
drawn into a layer of its own and graded as that layer is laid down; the table rides in the segments buffer, since a
stage has only four storage buffers on every GPU. Not yet: the master `curve`, and LUTs on the web (its media is not
wired yet).

## Shader: a box drawn by its own fragment shader (built)

`<Shader w h frag={`…`} resolution={0.5} uSpeed={…} uTint="…" />` draws its box with a fragment shader written as
WebGL 1 writes one (`gl_FragCoord` from the bottom left, `gl_FragColor`, loose `uniform`s), so the packs' shaders
(backgrounds, footage) and a person's own move over unchanged. `uRes` (the pixels it draws at) and `uT` (its element's
seconds) are given; every other `uniform` it declares comes from the attribute of its name: a number, keys or an
expression, or a colour (straight sRGB 0–1, or a choice between colours: `cond ? "#000" : accent`), a vector from
`uOrigin={[x, y]}` (each number its own value), and an array's element i from `name_i`. Floats, vectors and ints only;
no textures yet.

`engine/format/src/shader.rs` lifts the uniforms into one std140 block, wraps the source as GLSL 450, and reads and checks it
with naga (wgpu's own shader compiler), so a shader that does not compile is a diagnostic when the source compiles,
never a lost device. naga writes it out as WGSL. Each frame it draws into a texture of its own (kept while its size
holds), at `resolution` of the pixels the box covers, and that texture is laid down as a picture: placed, turned,
faded and blended as any picture is. The same path serves the web, as naga is pure Rust.

A filter is written once as a shader file, a component whose one element is a `<Shader>` reading `uIn`, and imported
where it is used; its instance is that `<Shader>` as an effect of its layer, its `params` the node's values
([nodes](nodes.md#node-catalogue)). MOGA's presets are files of that kind in `engine/library/shaders/`. A filter may be
drawn in several `<Step>`s, each reading the pictures of those before it ([nodes](nodes.md#node-catalogue)); bloom is.

## Before and after: the comparison video (#1238)

[The comparison video](https://media.botharness.ai/pr/3da0cee65f09/fc74d7927e91f2860c3ab9ea37c2652eb345540fd0ee69aeb525df0016371e41.mp4)
(39 s, 1920×1080, H.264) shows the same frames of the bench projects drawn two ways, side by side:

- **Before** is the old stage's export (`moga render`, Chromium);
- **After** is the wgpu engine: the project converted by `engine/convert.ts` (Kumomado with its components live), then
  `moga-gpu --source … --encode`, with `--outside cef` for live Html pages.

Each shot notes its PSNR on screen: After against Before over all the shot's frames, measured on the two exports
(both H.264 at CRF 18, so a little of each number is the encoder's). Made on 2026-12-14 from `feature/wgpu` at
3da0cee6, on the M2 Pro. The projects are the bench copies of the Hub projects named below.

| project         | composition | frames (fps)   | what it shows                                              | PSNR     |
| --------------- | ----------- | -------------- | ---------------------------------------------------------- | -------- |
| kumomado-launch | launch      | 420–659 (60)   | camera dolly through clouds; live Html pages               | 23.81 dB |
| kumomado-launch | launch      | 1140–1379 (60) | live Html pages (a phone UI) under the scene camera; fades | 27.06 dB |
| kumomado-launch | launch      | 1800–2039 (60) | cards and type as live Html pages; camera move             | 27.48 dB |
| kiko-promo-film | promo       | 30–149 (30)    | Chinese type and the mascot                                | 29.63 dB |
| kiko-promo-film | promo       | 465–584 (30)   | a recorded UI clip, then radial glows on a dark ground     | 20.86 dB |
| moga-sample     | moga-promo  | 0–239 (60)     | morph shapes bursting, the logo charging; motion blur      | 32.52 dB |
| moga-sample     | moga-promo  | 1680–1919 (60) | type and an icon fading in                                 | 27.21 dB |
| moga-sample     | moga-promo  | 3000–3239 (60) | a before/after slider over a card; a timeline              | 32.64 dB |
| motion-poster   | poster      | 90–209 (30)    | a portrait poster over footage, sparkles                   | 41.75 dB |

What the numbers hold:

- **Fades and gradients default to linear light** in the engine, so text mid-fade and glows fading to transparent
  differ from the stage by design. These differences carry most of the lower numbers on the light grounds
  (moga-promo 1680–1919, kiko 30–149), and the glows on the dark ground of kiko 465–584, where a small difference
  counts for more.
- **Two gaps the video shows:**
  - in kumomado 420–659, the window page (a live component) is drawn small from 7.5 s to 8.3 s (frames 450–498),
    then matches (about 39 dB);
  - in kiko, the small dot between 给你的 and the next words is not drawn.
- Where neither applies (kumomado after 8.3 s, the poster), frames measure 33–41 dB, close to what the encoder
  itself leaves.

## MOGA 1.0.0: what it takes (desktop and web; phones later)

The engine draws both benchmark projects close to the old route (side-by-side videos of extract taste and moga-promo),
but the Studio, `ops/`, MCP and CLI still read JSON and draw with the DOM stage. 1.0 is the switch. Decided by the
owner:

- **Cloud sync is in 1.0.** Syncing TSX projects edit by edit (backlog item 8) is required, not later.
- **Components follow the format, or they are not imported.** A project's components are TSX written in the engine's
  subset (basics, `defineParams`, no imports outside it). There is no arbitrary JavaScript or React: a component that
  does not pass the compile and lint check is refused at import with the line, the column and the supported way to
  write it. The converter turns old components into the subset where it can and names what it cannot.

The web's part of 1.0 (the engine in a worker, the seams each platform fills, and what blocks the browser today)
is [web.md](web.md).

Required for 1.0, roughly in order (estimates are rough):

1. The project format switches to TSX: `ops/`, MCP, CLI and the timeline read the source and write it back through
   the engine's own printer, in one canonical layout (decided in tsx-format.md: comments and order kept, the author's
   layout not). The engine exposes the tree and the printer to TypeScript, natively and in Wasm, and a tree printed
   and read again is the same tree. The largest piece, 4–6 weeks.
2. The Studio previews with the engine: a native surface on the desktop, Wasm on WebGPU in the web version (3–4
   weeks). A browser without WebGPU is told so.
3. Component import as above: the check at import, and the converter for old components (2–3 weeks).
4. Old projects are converted when opened and checked frame by frame; every example and Hub project passes. Drawing
   gaps still to close: gradient fills, the dot grid, per-unit font weight, blend modes, `front` and lines in depth
   sorted piece by piece (2–3 weeks).
5. Export and video decoding through the engine (the media thread), 2–3 weeks. MOGA leaves the Chromium stage at 1.0
   (decided by the owner): the engine's route for TSX (`ops/engine-draw.ts`) becomes the only one (the
   export-time JSON route is gone, #1497: JSON reaches the engine only through migration), and each render Chromium still
   takes (assets) goes as the engine covers it.
6. Cloud sync of TSX projects by element id: built in TypeScript ([tsx-format](tsx-format.md#built), PR 1085), with
   the web version; the engine's own parser replaces the stand-in when item 1 exposes it.
7. Speed on real GPUs: Metal, Windows, Safari and Chrome; the Morph cache (1 week).
8. Expressions as capable as After Effects' ([tsx-expressions](tsx-expressions.md), decided by the owner): tier 1
   (conditions, `const`, keyframes under `value`, `wiggle`/`noise`, `loopOut`, `valueAt`, `ease`, `token`, `duration`,
   string parameters, `when`, each text unit) before the component rewrite needs it; then tier 2 (vectors, another
   element's parameter, functions of one's own), then tier 3 (mapping literal data). With them (decided 2026-12-13):
   references to other elements' outputs (`ref("id").out`, typed), the per-element domain `(t, p) => …` compiled to a
   native loop on several threads, `hash` and 2D `noise`, and values driven by audio (`ref("music").level`, `.band(k)`).
   A composition is a stack of layers and each layer a small graph of nodes; the tag is the layer's kind; what has its
   own time is only a layer; several pictures together are a composition; effects nest in what they change; an
   adjustment may name what it applies to (`to`); a track matte is the one picture reference across layers; a broken
   reference degrades one attribute instead of the whole composition ([tsx-expressions](tsx-expressions.md#layers-and-nodes)),
   tested as [tsx-format](tsx-format.md#checked) lists. The converter turns the engine's `Group` into `<Layer>` and
   `mask="alpha"` into a matte. Reading another layer's picture as numbers (`sample`) is after 1.0.
9. The parameter panel and the graph view, both in 1.0 (decided by the owner, 2026-12-13): the panel as
   [parameters a person can tune](#parameters-a-person-can-tune-in-what-an-ai-wrote-accepted-not-built), the graph as
   [graph-view](graph-view.md), each writing back through the source spans.

Later: `kf(t)`, point sets, fields and the Solver's elements in the graph, WGSL shader components, the candidates in items 11 and 12 (each A/B tested),
built-ins such as glow, particles and tracking, baked preview, GLES/WebGL2, phones.

Before `feature/wgpu` merges into main: main is merged into it first; items 1, 2, 4 and 5 are done (the Studio edits,
previews and exports in the new format, with no fallback to Chromium left); every example converts and compares frame by frame; CI is green; the
release notes say 1.0 is a breaking version and how to migrate.

When 1.0 is released, not before (decided by the owner, 2026-12-13): publish the official packs as source packages,
each one's next version under its name (`node scripts/official-package.ts <pack> --publish` for every pack with a
port in `engine/library/`, [hub](hub.md#source-packages)), with their covers drawn by the engine. Until then the Hub
keeps the 0.x bundles the released MOGA imports. Shipped with them, so a source package plays wherever its 0.x
bundle did (decided by the owner, 2026-12-13):

- **The Marketplace's live preview** (trymoga.app/market and the Studio's): the engine's Wasm build on WebGPU in the
  preview, the Hub serving a source package's `.tsx` files as they are (no esbuild build, `hub/worker.ts` stage); where
  a browser has no WebGPU, the covers or a short clip the engine rendered. HTML material keeps its web view.
- **The npm packages**: `moga-studio` (CLI and MCP) carries the engine and the official `engine/library/` so a TSX
  project renders offline. The engine is a package per platform (`moga-studio-<platform>-<arch>`, the desktop release's
  own `moga-gpu` and `moga-denoise`, `scripts/engine-package.ts`) that `moga-studio` names as optional at its own
  version, so npm brings one, checks it as any package, and nothing is fetched at first use; CEF alone is, for `<Html>`
  layers (`ops/cef.ts`), being 140 to 440 MB. The Docker image builds the same packages from source for its own
  architecture and draws with Mesa's driver. `@moga/player` plays a source package's components through the engine's Wasm build in a web
  page, React, Remotion and HyperFrames, as it plays 0.x components today; the shadcn items (`/r/`, `motioncn`) install a
  source package's `.tsx` with that player.

## Backlog (in order; this list is the record of what is left)

Done on `claude/project-thread-d9dnmv` so far: Path and Morph as path operations, camera and depth, time remap and
clip, compositions as components, audio, the old-project converter (`engine/convert.ts`) and the comparison
(`engine/compare.ts --source`), motion blur, Gaussian blur, depth of field and per-unit text blur, nested compositions
keeping their own frames, `scaleX`/`scaleY`, lines in depth (`<Path points>`).

1. **moga-promo gaps the converter still reports:** ~~`m3e-icon-button` (like/dislike) from basics~~ (done);
   ~~typing and caret~~ (done); per-unit font weight.
2. **Morph cost:** cache each Morph's children by their parameters (the poster lost 22% on the Mac: 313 → 244 fps).
3. **extract taste (`kiko-promo-film` on the Hub, kept unmodified on the Mac at
   `~/code/moga-bench-projects/kiko-promo-film`):** its 8 project components (pill-headline, kiko-agent, chat-bubble,
   studio-window, taste-card, web-preview, night-ground) rewritten as TSX from basics; adjustment layers with a LUT
   (`media/luts/moga-indigo.cube`) as an engine colour operation; the 3D turn of kiko-agent (yaw, pitch).
4. **Side-by-side videos:** render the old route (`moga still`/render, frame-exact) and the engine from the same
   project, frame for frame, for both benchmark projects; performance on the Mac (Metal) and BEAR-PC.
5. **Parameters a person can tune** (section above), then `kf(t)` keys and the converter writing authored eases
   instead of per-frame keys.
6. **Engine built-ins from the coverage plan:** glow, lens blur (beyond the Gaussian), colour management, particles,
   tracking, optical flow.
7. **Folding in:** switch format.rs to `engine/format/src/eval` (keys, eases); fold the backend-independent parts of
   render-graph.md (plan per composition, layer order, adjustments, depth runs, per-frame cache, key oracle) into this
   document and the Rust compile step.
8. **Syncing TSX projects in the cloud, edit by edit (required for 1.0).** Today's live sync (docs/decisions/sync.md, core/sync-patch.ts)
   sends changes by property, the last write winning. A whole TSX file synced as one value would lose one person's
   edit whenever two people change the same file. To weigh: (a) the room syncs the parsed structure, each element and
   parameter matched by a stable id, and the compiler writes it back to TSX (the spans write-back already uses); (b)
   the room merges the text collaboratively; (c) a Git-style three-way merge on structure: the shadow (the last
   version the device and the room agreed on) is the common ancestor, and the merge matches the parsed structure by
   stable id rather than comparing lines. Edits to different parameters of one element both survive (a line diff
   conflicts when one person changes the `size` of `<Star size={40} color="red" />` and another its `color`); only one
   parameter changed twice is a real conflict, settled by the later write winning and the other side told. Text diff
   is the fallback only inside a unit that can't be split further, such as an expression. Offline edits then merge on
   their own when the device reconnects. First find out how component source syncs today. An AI's edits go through the
   same sync as a person's.
   _Decided 2026-12-12 in [the TSX format](tsx-format.md#recommend) (way E, built): the tree syncs through the room as
   JSON does, the file is printed from it canonically; the format's contract for people and agents outside MOGA is
   [part 1](tsx-format.md#who) there._
9. ~~**Engine hooks for baked preview**~~ (built: baked frames are a clip, `Media::insert_frames`, read ahead on several threads; `moga-play --baked … --report`; see [media.md](media.md#preview). The stage's `gpuMs` is not reported yet: it needs timestamp queries) (asked by the live-or-bake work): a call that draws one external RGBA frame
   (`media::Picture` through `Op::Picture` today), and a per-frame report `{ frame, sampleMs, encodeMs, gpuMs }` from the
   stage; frame keys for wgpu frames (`core/bake-key.ts` plus a renderer field until the Rust compile step has its own).
10. **WGSL shader components** (from how Caddis does it: naga 28 compiles at run time, nothing is precompiled).
    Decided (2026-12-13, after 1.0): people may write their own shader components. A shader component goes through the
    same parameters and import check as any other component. It reads only its own parameters, the time and the
    picture under it. The details below stay to be settled when it is built.
    1. A person or an AI writes only a `shade(uv)` function; the engine generates the bindings, the time input and the
       entry point. Its declared parameters go to the parameters panel (`defineParams`).
    2. Our compile and lint check parses and validates it with naga, which needs no GPU, so it runs on the server, the
       command line and Wasm. An AI gets structured errors: file, line, column, message and span.
    3. A shader that fails to compile keeps rendering with its last version that compiled.
    4. The cache key is the source, the generated wrapper, the naga and wgpu versions and the backend together; on
       Vulkan, wgpu's pipeline cache as well.
    5. Platforms: iOS through naga to MSL, tested against Metal's limits; Android on Vulkan first, with fewer features
       when it falls back to GLES; on the web the browser compiles the WGSL, but naga still runs so every platform
       reports the same errors.
    6. Code that depends on resolution (`textureLoad`, `textureDimensions`) is discouraged; one that uses it renders at
       1:1 pixels.
    7. Optional: import Shadertoy GLSL through naga's GLSL front end.
    8. Open: Caddis shows no guard against a shader that loops forever beyond the system's GPU timeout; ours is still
       to be decided.
11. **Lessons from other wgpu renderers** (a survey of Vello/vello_gpu, Graphite, Bevy, Rerun's re_renderer, rend3, Iced,
    GPUI, Ruffle and glyphon/cosmic-text, written without reading `engine/`; estimates are theirs, and each point
    says where the engine stands today).

    **Candidates, not a plan.** Nothing here (or in item 10) is copied as is. Each point is first measured before and
    after on MOGA's own scenes (the poster, moga-promo, extract taste): frame time on the Mac (Metal) and on a
    phone-class device, GPU memory, and, for pictures that should not change, the pixel difference or PSNR against
    today's output. It is adopted only when the gain is clear and worth its cost; otherwise its results are written
    down here and it is dropped. Each point names the measure that decides it.
    1. **Data textures for GLES and WebGL2** (1–2 weeks). The pipelines read five storage buffers today (`gpu.rs`
       bind group 0; pictures already share the boxes' buffer to stay inside downlevel limits). Put the records in an
       `Rgba32Uint` texture read with `textureLoad` (width a power of two, rows wrapped, at most 4096), as vello_gpu,
       re_renderer and GPUI do; GPUI shares one record layout between both shaders and pins it with a unit test.
       Fallback: chunked uniform arrays (at most 4 KiB a block on WebGL2). This is also the web's WebGL2 path: Rerun
       uses WebGL by default on Firefox and Safari, and Graphite uses WebGL2. Decided by: runs on GLES/WebGL2 at all, then frame time against storage buffers where both run; pixels unchanged.
    2. **Texture lifetimes in a render graph, reused within a frame** (1–2 weeks). Today the working textures are kept
       by nesting depth at the frame's size (`Rgba16Float`). Each pass declares its inputs and outputs, intermediate
       textures are lent from first to last use (rend3) and a pass with no output is dropped; with vello_gpu's
       odd/even pages by depth and Graphite's 64 px size buckets. Saves the most memory on phones. Decided by: GPU memory on a phone-class device for scenes with nested layers and blur; frame time no worse.
    3. **A resource pool across frames with a byte budget** (days). Rerun's reference-counted pool: reused the next
       frame when the description matches, otherwise destroyed a frame later; bytes counted, capped on phones. Not
       Ruffle's dropping of the offscreen pool every frame. (Pictures already live two frames past their last use.) Decided by: frame time spikes when layers appear and go (scrubbing), and peak GPU memory.
    4. **Cache keys only on what a subtree reads** (1–2 weeks). Partly done: an outline that reads neither `t` nor `i`
       is kept on its element (PR 1052), and the path cache is keyed by parameter values. Still to do: the same static
       check for whole drawn subtrees (Graphite), with a many-entry LRU rather than Graphite's single entry, so
       scrubbing back and forth doesn't redo work. Done for top-level elements that read no time (#2228,
       [layer cache](media.md#layer-cache)): sampled once and kept as GPU textures; nested steady subtrees
       under a moving parent are not yet kept. Decided by: CPU sample time per frame while playing and while scrubbing back and forth.
    5. **GPUI's Slug-style analytic coverage for paths** (2–3 weeks): the CPU bins segments and records each bin's
       starting winding, the fragment shader works out exact coverage. No MSAA or triangulation, independent of scale,
       and it draws skrifa glyph outlines too. The engine already draws paths and glyphs with exact coverage and no
       MSAA; benchmark against today's Draw before changing anything. Decided by: frame time on path- and text-heavy frames, and PSNR against today's coverage (must not drop).
       First step done (#2068): a path over at least 32 rows is cut into bands of 16 rows of frame px (`bands` in
       gpu.rs). Each band is an instance of its own, which reads only the segments that can cross its rows and is drawn
       only between their leftmost and rightmost x there. Exact: a row's coverage sums only segments that cross it; left
       of them all it is nothing, and right of them all it is the closed outline's winding, also nothing. A path is cut
       whenever that lowers pixels run times segments read; no segment count is assumed, as a thin strand of a few dozen
       segments turned across hundreds of rows gains about tenfold too. Binning across x as well (per-tile segments plus
       the winding carried in from the left, as Vello and Pathfinder do) would also drop the segments left of a pixel
       within its span; not needed yet.
    6. **Two kinds of blend modes** (Ruffle; about 1 week and 2 days). Those the fixed pipeline can do stay in the
       current pass; the rest break the batch and read a copy of the backdrop. Offscreen layers sized by content
       bounds plus the filter's reach, not the full screen (blurred layers already composite only their area grown by
       3σ). GPUI's erf rounded-rectangle blur, so a box's shadow or glow needs no offscreen blur. Decided by: frame time and GPU memory for shadows and glows; PSNR of the erf shadow against today's blurred layer.
    7. **Two paths for text** (about 1 week). Steady sizes from a glyph atlas (R8 masks plus RGBA colour, evicted by
       generation before it grows); sizes or rotations that animate, and large text, as outlines (point 5), cached by
       (font, glyph) whatever the size; subpixel binning off while animating so nothing shimmers. Decided by: frame time on text-heavy scenes, and no visible shimmer in animated sizes (PSNR frame to frame).
    8. **Pipeline cache and deterministic export** (2–3 days). Pipelines cached by (shader, defines, format, sample
       count). Preview skips one that isn't ready; export blocks before frame 0 until every known variant is warm
       (Bevy). Export fixes sample count, tolerances and bin sizes so results don't vary by device. Decided by: time to the first frame of an export, and identical pixels for one export on two devices.
    9. **Blur** (about 1 week). Downsample, then a separable Gaussian using linear sampling to halve the taps, then
       upsample; σ in device space; bounds grown before allocating (vello_gpu). Today: a full-resolution separable
       Gaussian with a stride of σ/8, σ already in screen pixels. Decided by: frame time at large σ and PSNR against today's full-resolution blur.
       Done for σ ≥ 8 px (#2058): the layer is averaged into a copy at 1/k size (k the largest power of two at most
       σ/4, up to 32), blurred there across and down with σ' = √(σ²/k² − ¼) (the box and the tent drawing back add
       k²/12 and k²/6 of variance), and drawn back between its texels (`blur_scale`, `shrink_fs`, `grow_fs`). The
       capped taps had made every pixel pay 2 × 49 reads past σ = 8 whatever the radius: a 1080p frame of 24 cards on
       lavapipe took 451–496 ms at σ 8–150 and now 55–102 ms, and inside the frame it is nearer the exact Gaussian than
       the strided taps were (σ 60: mean error 0.36 against 0.97 of 255, p99 1.5 against 3.5), since averaging first
       leaves no line between taps. Linear-sampling tap halving is not needed at these sizes.
    10. **At most 2–4 submissions in flight** (Rerun), and rebuilding GPU resources from the paths kept on the CPU when
        the device is lost (Bevy) (days). Decided by: latency and frame time under load; recovery after a forced device loss.

    To avoid: compute-based Vello (experimental, no GLES or WebGL); a Bevy-style scheduled render graph; core
    rasterization built on compute or indirect draws (only as optional fast paths); 8-bit intermediate textures
    (banding); on tile GPUs, MSAA resolved before tonemapping; embedding vello_gpu as is (it panics, has no masks and
    no strip cache across frames).

12. **Lessons from EffectCraft and FilmCraft** (ArtCraft's open-source Rust + wgpu compositor and editor: video tools,
    closer to MOGA than the renderers in item 11). Candidates under the same rule as item 11: each is A/B tested on
    MOGA's own scenes first and adopted only for a clear gain; none of this has been run here, and the figures are
    their own. Lines up with the live-or-bake work. Their shared ground: a CPU reference renderer checks the GPU's
    output (to about 1/255), time is in whole ticks, every cache is named by a content hash.
    1. **Baked results named by stable segments plus a relative-time content hash.** Segments cut where an element
       appears or goes, or at a transition; only properties that change pixels are hashed, with times relative to the
       segment's start; undo and moving everything in time keep the cache. Decided by: cache hit rate after an edit,
       share of baked frames reused after an undo, frames rebaked per edit.
    2. **Bake by each segment's estimated cost**, calibrated per device: bake past k × the frame time (FilmCraft uses
       k = 1.5). Decided by: dropped frames, bake time and disk used, precision and recall of the estimate against
       measured drops.
    3. **Static analysis of the TSX sorts each element as static, moving only in its place, or changing in content.**
       EffectCraft keeps a hand-written TIME_DEPENDENT list; ours comes from the AST (the `uses_t` flags already
       exist), with a test that every built-in reading time is marked. Decided by: GPU time per frame, offscreen
       passes, cache memory; the whole film's per-frame difference must be 0.
    4. **A cheap reference renderer and GPU comparison tests guard export**: lavapipe or WARP running the same wgpu
       path first; thresholds like p99 ≤ 6/255 and mean < 1.5/255, tighter for 16-bit; scratch textures filled with
       NaN under test. Decided by: PSNR, p99 and maximum difference against the reference on Mac, iOS, Android and
       Wasm; bugs caught.
    5. **Export takes one fixed render path and is byte-for-byte reproducible**: no per-frame choice of path; batch
       splits and interleaving fixed; hardware encoding an explicit option. For bit-identical results across platforms,
       a deterministic libm on the CPU side (inferred), otherwise a table per platform. Decided by: equal hashes of two
       exports, pixel difference across devices, export time and peak memory with overlap on.
    6. **Preview stand-ins**: only an older result of the same time and the same options stands in, never another
       time; while a parameter is dragged the latest finished result shows, and results arriving out of order never
       step the picture back. Decided by: input-to-pixel latency, time stalled, visibly wrong frames (must be 0).
    7. **Playback scheduling**: start only frames that can still make it, cancel those the playhead has passed, draft
       quality only while playing. Decided by: dropped frames, time to first frame, time from pause to the exact
       picture, power and heat on phones.
    8. **Wasm**: content-keyed delayed readback, multi-pass convergence (only where the web needs a readback within a
       frame). Decided by: passes per frame, time per frame, difference from native.
13. **Later:** mobile-only engine work (on hold); the third benchmark (`examples/sample` promo.json: pictures, video,
    music).
