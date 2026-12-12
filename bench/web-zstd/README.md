# Baked frames in Wasm: zstd

The question ([web.md](../../docs/decisions/web.md#baked-frames)): can a browser read MOGA's lossless baked frames
(`.rgba.z`, Zstandard) fast enough to play them? Browsers' `DecompressionStream` has no `zstd`, so the decoder is Wasm.

```sh
cargo +stable build --release --target wasm32-unknown-unknown --manifest-path bench/web-zstd/Cargo.toml
# frames: raw RGBA, 3840×2160 (any 4K frame; the numbers in web.md are two Studio screenshots scaled up)
node bench/web-zstd/bench.mjs bench/web-zstd/target/wasm32-unknown-unknown/release/web_zstd.wasm frame-*.rgba
```

It times one frame decoded by zstd's C library compiled to Wasm (clang, `zstd-sys`'s Wasm shim), by `ruzstd` (pure
Rust) and by Node's own native zstd, each on the raw frame and on the frame predicted from the row above (as MOG2
writes it), plus xxh3 over the result.
