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

`engine/` is one Rust crate (Vello 0.12 on wgpu 30 for paths and glyphs, Parley for text layout) with two targets:

- **Native**, no window: `moga-gpu` draws display lists to PNG (Vulkan, Metal or DX12; lavapipe on a machine with no
  GPU, so it keeps MOGA's headless rule).
- **Browser**: the same crate compiled to Wasm (`wasm-bindgen`, 4.1 MB, 1.3 MB gzipped) draws into a canvas over
  WebGPU.

The document is still read by TypeScript. `engine/display-list.ts` samples a composition at a frame with the same core
the stage uses (`compile`, `groupsAt`, `layerProps`, `cameraProps`, `project`) and hands the engine a flat list of
boxes, paths, texts and pushes with every value resolved. The engine knows nothing of time, keyframes, springs or
tokens. This is the "paint" fold of the render plan (`render-graph.md`): one plan, a DOM backend and a GPU backend.

Measured on 2026-12-11 in a cloud container with no GPU (lavapipe and SwiftShader, so pixels count and speed does not),
on `engine/fixture` (boxes, a ring, a star, an ellipse, two texts in Google Sans Flex; springs on scale, opacity,
position and rotation):

| Comparison                                       | Frames            | PSNR         | Pixels off by ≥ 12/255 |
| ------------------------------------------------ | ----------------- | ------------ | ---------------------- |
| Stage (`moga still`, Chromium) vs engine, native | 0, 6, 12 (shapes) | 55.1–58.2 dB | 0.03–0.04 %            |
| Stage vs engine, native, with text on screen     | 24 … 119          | 44.4–46.7 dB | 0.22–0.25 %            |
| Engine native (Vulkan) vs engine Wasm (WebGPU)   | 0, 60, 119        | 80.6–82.5 dB | 0 (worst 3/255)        |

What is left between the stage and the engine is anti-aliasing at glyph and shape edges; the shapes, positions,
colours and fades agree. Text needed one fix to agree: Blink rounds a face's ascent and descent to whole pixels and
floors the half leading, which moved every line by up to a pixel (`engine/src/lib.rs`). Faces are registered as the
stage's `@font-face` rules declare them, each subset under its family for its unicode-range, so a family made of
subsets is composed as a browser composes it.

Of the 1,701 elements and groups in `examples/*` (eight frames of every composition, `node engine/coverage.ts
examples/*`), the engine draws 975 exactly. The rest, by first reason:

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
| fonts other than the stage's default faces           |    10 |
| pictures, video, code pages, depth of field, shadows |    13 |

Everything but the first row is a feature of the engine to write (clips, masks and blur are layers and passes; typing
and split text are glyph ranges; video is an imported texture, IOSurface natively and WebCodecs `VideoFrame` on the
web). The first row is the real question.

## The web

The engine runs in the browser as Wasm on WebGPU, which Chrome and Edge (113+), Safari 26 and Firefox (141+ on
Windows, 145+ on Apple silicon macOS) ship. Chrome on Android needs Android 12 and a Qualcomm or ARM GPU. Vello needs
compute shaders, so there is no WebGL fallback: a browser without WebGPU keeps the DOM stage. Native and web draw the
same pixels because they run the same code, which the DOM stage never promised across WebKit and Chromium.

## Components and code: what "replacing WebKit" means

A third of the elements the engine leaves out are components: a project's own `component.tsx` whose `renderAt` builds
DOM every frame. Replacing WebKit means they draw something else. Three ways, not exclusive:

1. **Components return a node tree instead of DOM.** The same TSX an LLM writes today, with a CSS subset that the
   engine lays out (Taffy for flex and grid, Parley for text) and draws (Vello). `renderAt(t, props, ctx)` stays; JSX
   makes engine nodes instead of elements. This keeps what LLMs are good at (JSX, flexbox, CSS properties) while the
   engine owns every pixel. It needs a JS runtime on native (the Studio already has one; renders need one too).
2. **Effects as shader nodes.** What CSS filters and WebGL code layers do today becomes WGSL passes the engine runs
   between layers, and an operation lists and checks them like components.
3. **WebKit as one source among others.** An `html` or `code` element (a frozen website, a three.js page) is drawn by
   a WebView offscreen into a texture, so the few elements that need a browser keep one, and everything else does not
   wait for it.

The document itself does not change: agents already author compositions through operations (MCP, CLI) as JSON, not
HTML, so the LLM-authoring advantage at the composition level does not depend on the renderer.

## Open questions before any further step

- **Speed on real GPUs.** The numbers above come from CPU rasterisers. The next measurement is `moga-gpu` on Metal and
  the Wasm build in Safari and Chrome on the same Mac, against the WK stage, on the `bench/studio-metal` scenes.
- **NSH.** `nsh-gpu` 0.9.0 is on wgpu 29; Vello 0.12 needs wgpu 30 (Vello 0.10 is the last on 29). Embedding the engine
  in the Studio's `gpuView` needs the two to agree.
- **CJK text.** The stage names Noto Sans SC but MOGA ships no CJK face, so today each machine draws Chinese with what
  it has. The engine draws only faces it is given, so it needs one shipped (which would also make the DOM stage agree
  across machines).
- **The pixel oracle.** Frame keys and caches (`core/frame-keyer.ts`) describe pictures; a second backend needs the
  monkey's pixel oracle to run per backend.
