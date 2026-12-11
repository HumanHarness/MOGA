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

The document is still read by TypeScript. `engine/display-list.ts` samples a composition at a frame with the same core
the stage uses (`compile`, `groupsAt`, `layerProps`, `cameraProps`, `project`) and hands the engine a flat list of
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
  as 8-bit sRGB. Blending happens in sRGB-encoded values by default, as a browser composites CSS, so frames match the
  stage. `Blend::Linear` (`moga-gpu --linear`) linearises colours first and encodes once at the end: light adds up
  and colours meet without dark fringes, but edges no longer match the stage. Which one a project uses is a later
  decision; the working texture already has room for linear light and for wide-gamut colour.

Glyph outlines come from skrifa and are cached per font, glyph, size and variation. Colour glyphs (emoji) are not
drawn yet; they will be textures.

### Fonts

The engine draws with the faces the stage loads, read from the stylesheets `runtime/stage.html` links: fontsource's
Roboto, Noto Sans SC, Noto Serif and JetBrains Mono, and Google Sans Flex from `runtime/m3e.css`. Each `@font-face` is
registered with its family, weight, style and unicode-range (`engine/fonts.ts`, Fontique's overrides), so a family
made of subsets is composed as a browser composes it, and only the subsets the frames use are loaded, as
`runtime/fonts-load.ts` does for the stage. These shipped faces are the default, so Chinese is drawn the same on every
machine. A family that no shipped face has is looked up among the device's own fonts (Core Text on macOS, DirectWrite
on Windows, fontconfig on Linux, through Fontique), with the project's language deciding which CJK forms a fallback
uses (简体, 繁體, 日本語). The browser build cannot reach device fonts, so there a device family falls back to the
shipped faces.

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

On lavapipe (4 CPU cores) the engine draws `film` at 75 frames per second at 1920×1080 with the RGBA16F working
texture, 85 with an 8-bit one: the cost of 16-bit float blending on a CPU rasteriser, which a GPU does not pay the same
way. In SwiftShader the browser build plays at the display's rate with 0.4 ms of script per frame.

Of the 1,701 elements and groups in `examples/*` (eight frames of every composition, `node engine/coverage.ts
examples/*`), the engine draws 985 exactly. The rest, by first reason:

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

## The web

The engine runs in the browser as Wasm on WebGPU, which Chrome and Edge (113+), Safari 26 and Firefox (141+ on
Windows, 145+ on Apple silicon macOS) ship. Chrome on Android needs Android 12 and a Qualcomm or ARM GPU. The engine uses
storage buffers in its fragment shaders, so there is no WebGL fallback: a browser without WebGPU keeps the DOM stage. Native and web draw the
same pixels because they run the same code, which the DOM stage never promised across WebKit and Chromium.

## Components and code: the engine's own element format

The 317 component elements are not made to work. A component that builds its own DOM is not drawn by the engine, and
the engine grows no DOM compatibility for it. Instead the engine gets an element format of its own that AI writes well,
and existing components are rewritten into it, by AI, in bulk.

- **What AI writes looks like TSX with a subset of CSS.** Nodes (box, text, path, image, group) with flex layout and
  the CSS properties the engine draws. It compiles to JSON, the engine's own format; the JSON is what the engine reads,
  stores and diffs, never what AI is asked to write.
- **What is not supported fails loudly.** The compiler names the property, the node and what to write instead, and a
  rendered frame comes back with every check, so an agent can see what it drew and fix it without a person. The
  rewrite of the existing components is that loop run over each one.
- **The Code layer.** A layer whose content is such a format file. It declares its parameters (type, default, range),
  and the engine reads which ones vary and which can be keyframed, and shows those as tracks on the layer in the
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
- **WebKit later, as a plugin.** Once the engine is stable, an `html` element (a frozen website, a three.js page) can
  be drawn by an offscreen WebView baked into a texture and fed into the render graph. Nothing else waits for it.

The composition document does not change: agents already author compositions through operations (MCP, CLI) as JSON,
not HTML.

## Open questions before any further step

- **Speed on real GPUs.** The numbers above come from CPU rasterisers. The next measurement is `moga-gpu` on Metal and
  the Wasm build in Safari and Chrome on the same Mac, against the WK stage, on the `bench/studio-metal` scenes.
- **Linear light or browser blending.** The working texture supports both; a project, or the whole product, has to
  pick one, and linear light gives up matching the DOM stage.
- **Hinting.** Whether the engine should hint glyphs as FreeType does on Linux, or stay unhinted as macOS draws, decides
  how close Chinese can get to the stage on each OS.
- **The pixel oracle.** Frame keys and caches (`core/frame-keyer.ts`) describe pictures; a second backend needs the
  monkey's pixel oracle to run per backend.
