# Verify GPU frames and observe their cost

Use this repository check on a renderer change, or to give another agent a small case it can draw again.
From the repository root with dependencies installed, build the native tool once and rebuild after Rust changes.

```sh
cargo build --release --manifest-path engine/Cargo.toml --bin moga-gpu
pnpm --silent verify:gpu --index 2
pnpm --silent verify:gpu --seed 1 --count 6
```

Both commands write a single JSON report to stdout. `MOGA_GPU` selects an alternate binary. Each side of each comparison
starts a fresh process on the same adapter. No display is needed. Software Vulkan works for pixel and resource checks.

## Compare sibling batching

`pnpm --silent verify:gpu --batching --index 1 --budget 0` draws the same 4K composition twice. A uses
`--no-layer-batching --observe --json` and B uses the default renderer. Both use the wider bar for a slots case
and the full history for a playback case. The report checks the target RGBA bytes, item count and pass savings.
Look for a positive `batchedLayers` on a case meant to exercise the optimization. Zero means both runs kept
independent passes. Include `--batching` when replaying a case from this mode.

## Read a finding

Each run creates a new directory in `out/gpu-verify/` (override with `--out DIR`). Start with `report.json`.
Read `findings[].original` for the status, frame, pixel delta, adapter and the two clear and mip counts.
In its directory, compare `a.tsx` with `b.tsx`, the histories in `a.json` and `b.json`, and the target PNGs in `a/` and `b/`.

| Status     | Exit | Meaning                                                                                                                           |
| ---------- | ---- | --------------------------------------------------------------------------------------------------------------------------------- |
| `pass`     | 0    | Both target frames match exactly and no work warning fired.                                                                       |
| `warning`  | 0    | Pixels match and B clears at least twice as many offscreen pixels as A, including an increase from zero.                          |
| `mismatch` | 1    | Any RGBA channel changed. `pixels` counts changed pixels, those over one level, the worst channel delta and the first coordinate. |
| `error`    | 2    | The check could not finish. Check the binary, media, arguments and frame history before interpreting results.                     |

Errors take priority over mismatches, which take priority over warnings. A warning points to a case worth profiling.
Confirm a slowdown on an idle hardware GPU with repeated runs and the benchmark checklist before optimizing.

## Reproduce and reduce

Use the file at `findings[].replay` for the smallest reproduced case found so far. Use the original directory's
`case.json` to start over. Share this JSON with the checkout revision. Replay only accepts bounded parameters and
uses the checkout's generator and example image. It never runs a supplied TSX file.

```sh
node engine/ax/verify.ts --replay /path/to/case.json
node engine/ax/verify.ts --index 1 --budget 12
```

`--index` is zero-based. `--seed` is an unsigned 32-bit integer (default 1). `--count` accepts 1–128 cases (default 6).

- **0, mip** compares playback through a non-uniform scale change (A) with drawing the last frame directly (B).
  This can currently report a mismatch. Compare the target's `mipBindings` and the preceding frames' `mipChains`.
- **1, slots** widens a bar from 572 to 573 pixels with both edges covered. The visible frame should stay identical.
  Check the sizes and clear counts per slot to see whether the other groups now share a much larger texture.
- **2, control** keeps the image scale constant. CI runs this, the covered bar and a nested layer case (seed 1, index 3).
- **3 onward** vary nested opacity, clip, blur, frame history, image scales, group counts and widths near allocation boundaries.
  Two matching draws can share a bug. Keep using the fixture comparisons and native/Wasm checks for independent coverage.

`--budget` limits reduction attempts per finding to 0–128 (default 6, or 0 on replay). The reducer tries fewer
siblings, shorter histories, less nesting and fewer effects. It preserves the status and any channel difference over
one level. A final independent rerun must confirm the smaller case before it appears as `smaller` in the report.
A failed draw stops verification. A reduced example need not be the global minimum.

To find other cases like the covered bar, [search for jumps in GPU work](gpu-search.md) with a budget of render pairs.

## Observe one composition

```sh
engine/target/release/moga-gpu --source engine/fixture/source/layers.tsx --from 0 --to 1 --json --observe
```

Read `frames[].work` on the initial traversal. Observation is opt-in for native `--source` and `--frames` draws.
Missing draws fail the observed run. The extra `--repeat` traversals run with observation disabled.

- `passes` covers the working texture stack, excluding presentation, picture preparation and standalone shaders.
  `batchedLayers` counts absorbed siblings. Four layers sharing one pass save three clears and three parent
  loads, so this counter is three. `--no-layer-batching` also applies to the timed repeat loop.
  `clearPixels` counts offscreen clears only. `loadPixels` and `storePixels` include the frame. `slots` lists
  each working texture's depth, size, scratch flag and clear and load counts.
- `textureCount` and `textureBytes` count the live working textures once each, including the frame.
  `allocations` and `reuses` distinguish new textures from those retained across frames.
- `mipChains` and `mipLevels` count chains generated and levels drawn this frame, including level zero.
  `mipBindings` counts picture draw batches using a chain, including chains generated earlier.

These are logical counts derived from the renderer. Actual driver allocation, memory traffic and GPU time require separate measurements.

For an isolated comparison of layout budgets with identical frames, [run the hardware experiment](gpu-climb.md).
