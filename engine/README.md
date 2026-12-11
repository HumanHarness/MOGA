# GPU engine (prototype)

MOGA's frames drawn with wgpu by MOGA's own shaders (Parley lays out text), natively and in the browser over WebGPU,
from display lists that `display-list.ts` samples with MOGA's own core. Why, and what it shows: [the
decision](../docs/decisions/gpu-engine.md).

| File                  | What it is                                                                         |
| --------------------- | ---------------------------------------------------------------------------------- |
| `src/scene.rs`        | A frame as the engine draws it: boxes, paths, texts, pushes                        |
| `src/lib.rs`          | `Painter`: fonts, text layout and glyph outlines; a frame as GPU primitives        |
| `src/gpu.rs`          | `Renderer`: the pipelines, layers, the RGBA16F working texture and the present     |
| `src/shaders.wgsl`    | Rounded boxes (signed distance), paths and glyphs (exact area coverage), layers    |
| `src/bin/moga-gpu.rs` | Native, no window: display lists to PNG, with timings                              |
| `src/web.rs`          | The Wasm build's API: `createEngine(canvas)`, `addFont`, `draw`, `pixels`          |
| `display-list.ts`     | A composition at a frame as a display list (and what it leaves out, and why)       |
| `frames.ts`           | Writes a composition's display lists and the stage's faces                         |
| `fonts.ts`            | The faces the stage loads, with family, weight and unicode-range, as faces.json    |
| `compare.ts`          | The same frames from the stage (`moga still`) and the engine: PSNR and diff images |
| `coverage.ts`         | How much of a set of projects the engine draws                                     |
| `web/`                | The page, its server, and `check.ts` (Wasm against native, pixel for pixel)        |
| `fixture/`            | Shapes and text with springs (`film`), Chinese and a device font (`zh`)            |

## Run it

```sh
cargo build --release --manifest-path engine/Cargo.toml
node engine/compare.ts engine/fixture film --frames 0,12,36,60,119 --out engine/out
node engine/compare.ts engine/fixture zh --frames 0,30,89 --out engine/out/zh
node engine/coverage.ts examples/*

# the browser build
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130   # the version in Cargo.lock
cargo build --release --lib --target wasm32-unknown-unknown --manifest-path engine/Cargo.toml
wasm-bindgen --target web --out-dir engine/pkg engine/target/wasm32-unknown-unknown/release/moga_gpu.wasm
node engine/web/check.ts --out engine/out --frames 0,60,119 --play 5
node engine/web/serve.ts --out engine/out           # then open http://localhost:5190/?play
```

With no GPU, wgpu needs a software Vulkan driver (`apt install mesa-vulkan-drivers`, lavapipe); headless Chromium
draws WebGPU with SwiftShader. Both are CPU rasterisers: their pixels count, their speed does not.

`moga-gpu` looks up a family that no shipped face has among the device's own fonts; `--no-device-fonts` turns that
off (and skips the font scan at start). `--linear` blends in linear light instead of as the browser does.
