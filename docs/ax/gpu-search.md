# Search for jumps in GPU work

Use this repository check when changing how offscreen textures are shared. Each trial widens a bar by one pixel
under two opaque covers and compares two 4K frames. Additional clear pixels count only when every RGBA channel
matches. The renderer can use software Vulkan on a headless machine.

```sh
cargo build --release --manifest-path engine/Cargo.toml --bin moga-gpu
pnpm --silent search:gpu --seed 1 --budget 18
```

Start with `report.json` in the new directory printed as `dir`. Standard output contains the same JSON.
`--out DIR` selects a parent directory (default `out/gpu-search`). `MOGA_GPU` selects a different native binary.

- `best` holds the largest positive increase in offscreen `clearPixels` among matching pairs tried during exploration.
  `extraPixels` is B minus A. No increase leaves `best` absent.
- `reduced` keeps a separate one-card example when the same warning and extra work reproduce twice.
- `trials` records the inputs, adapter, results and paths in order, including reduction attempts.
  Each directory holds the [verification evidence](gpu.md), including both PNGs, TSX and the per-frame reports.
  Compare the `work.slots` entries in `a.json` and `b.json` to see which textures changed.

Pass the file named by `best.replay`, `reduced.replay` or any trial's `replay` to the verifier.
Share that `case.json` and the checkout revision when handing off the finding.

```sh
node engine/ax/verify.ts --replay /path/to/case.json
```

## How the next input is chosen

The unsigned 32-bit seed (default 1) chooses the order of four bar heights and the starting card count.
For each height the search bisects 64-pixel allocation boundaries, allowing for the box fringe and transparent border.
When A uses just the frame and one shared offscreen texture, the next bar is narrower. More textures steer the search
towards wider bars. If B at least doubles the clear area, the search doubles the card count up to 28 while
the increase keeps growing, then tries another height. The original hand-picked example gets no special treatment.

The budget (1–40, default 18) caps the total number of render pairs. When a warning leads the ranking with
two trials left, the search uses them to try and confirm the reduction. It can finish earlier if it runs out of candidates.

A matching run exits 0 with `pass` or `warning`. Even a one-level difference stops the run with `mismatch`
and exit 1. A mismatch has a null score. An invalid input, failed draw, changed adapter or failed confirmation
returns `error` and exit 2. Check `failedCase` for the trial directory when available.

These observations measure logical work. A different allocation policy may have multiple transitions or none, so
this bounded search can miss cases. Confirm the impact on frame times separately on hardware before optimizing.
