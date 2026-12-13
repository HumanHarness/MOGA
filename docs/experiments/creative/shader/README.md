# Two pictures in one fragment · #1268

Run here with Node. The first command has no dependencies. Open the generated page offline for the WebGL comparison.

```sh
node check.mjs
node check.mjs --html > demo.html
```

`over.frag` places a 1 × 3 picture over a 2 × 2 picture. Each fills the same 4 × 3 output. Fixtures and expected bytes start at the top left. GLSL samples from the bottom left at pixel centres, with linear filtering and clamped edges. Both inputs are premultiplied sRGB. At the upper left, half-opacity cyan over red gives [120,128,128,255]. Reversing the rows would put orange there. Multiplying by alpha again would darken the cyan.

The CPU checks all 12 pixels, including a seek from frame 4 back to 2. A known picture outside [2,4) binds transparent black. An unknown reference fails. The probe rejects cycles, malformed RGBA and excessive resources. Its illustrative caps are two inputs, 4096 px per side and 16 MiB for the input and output bytes combined. The browser compares frame 2 within one byte per channel to allow for filtering and rounding. Headless Chromium with SwiftShader matched exactly here.

## Engine boundary

This exercises WebGL independently. MOGA currently rejects `uOverlay`. In `engine/src/shader.rs`, `prepare` accepts only `uIn` and the generated `texture2D` macro discards the sampler name. Preserve each name through translation. Resolve references in `format.rs`, carry ordered inputs through `FilterOp` and bind their views and bounds in `gpu.rs` alongside the existing sampler. Keep the one-picture path intact. Test padded bounds and linear-light filtering before comparing engine pixels. This probe filters directly in sRGB, so intermediate colours may differ.

Try a frame-indexed, single-row spectrum as the second texture, sampled as data without colour conversion. For multiple passes, order dependencies before drawing and release each texture after its last reader. Budget intermediate bytes and reject cycles before allocation. Compute would also need explicit storage formats, dispatch limits and a fallback. A first sample could mask footage with an animated spectrum while retaining these tiny fixtures for regression checks.
