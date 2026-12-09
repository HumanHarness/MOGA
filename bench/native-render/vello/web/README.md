# The painter in a page (wasm + WebGPU)

The same Rust as `mogapaint` (the `vbench` library: `../src/lib.rs`), compiled to wasm, drawing display-list frames
into a canvas with WebGPU. The prototype page plays and scrubs frames made ahead.

```sh
cargo build --release --target wasm32-unknown-unknown            # .cargo/config.toml sets web_sys_unstable_apis
wasm-bindgen --target web --out-dir page/pkg --no-typescript target/wasm32-unknown-unknown/release/mogaweb.wasm
for f in $(seq 0 149); do node ../../moga/display-list.ts <project> <composition> $f; done > page/frames.ndjson
node page/serve.ts 8787 --project <project>                       # fonts from /tmp/moga-fonts (moga/fonts.py)
```

Open http://localhost:8787/ (`?play=1` plays at once). `window.PREVIEW` holds each draw's time; `stage.snapshot()`
reads the last frame back. Headless Chromium on SwiftShader loses its WebGPU device here, so checks run on a machine
with a GPU.
