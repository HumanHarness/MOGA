# Hill-climb the working texture budget on hardware

Use this repository experiment after [verifying GPU frames](gpu.md). It asks whether changing the area limit for
sharing layer textures can reduce native frame time while preserving pixels and the performance of a separate
composition. The tool recommends a candidate for review at most. It never writes a renderer setting or edits code.

## Run

Use an idle Mac or PC with an integrated or discrete GPU. Stop other benchmarks first. Build a release binary from
the checkout under test. From the repository root with dependencies installed, run one round.

```sh
cargo build --release --manifest-path engine/Cargo.toml --bin moga-gpu
pnpm --silent bench:gpu --steps 1
```

`MOGA_GPU` can select another release binary. A run always uses one executable. Check its SHA-256 and adapter in
the report. Keep the checkout revision with the report. To reproduce the experiment, pass the `replay` path
from stdout to a new run.

```sh
node engine/ax/climb.ts --replay /path/to/plan.json
```

The plan fixes the two source hashes, frame range, trials, repeats and step budget. Replay regenerates the sources
from the checkout and rejects a different plan. Decisions and later neighbours can change with the measurements.

## What a round tests

- The baseline budget is 100% of the area limit in `engine/src/gpu/targets.rs`. `--ax-layout` scales that limit
  inside a single native process. Higher limits allow more distinct texture sizes before siblings share one large
  size. The first round tests 75%, 100% and 125%. Each advance centres the next round on its winner. Later rounds
  try offsets of 12 and 6 percentage points within 50–150%, keeping the original baseline in every round.
  `--steps` accepts 1–3 and defaults to 2. The search stops when no neighbour qualifies.
- Training uses the covered 573-pixel bar with 28 small cards and a panel. The separate control uses
  `engine/fixture/source/cards.tsx`, 30 small opacity groups including 10 blurred groups. Both draw frames 0 and 1
  at 3840 × 2160. The control can veto a candidate and never contributes to its training score.
- Each round runs five interleaved trials per layout and composition, rotating the starting layout. The first round
  runs 30 processes. Each process checks the first traversal with `--observe` and writes the PNGs. The timed
  `--repeat 3` loop paints, draws and waits for GPU completion for six frames without readback or observation.
  Each trial contributes `1000 / framesPerSecond` milliseconds per frame to the range and median.
- Every observed frame must match the corresponding baseline PNG byte for byte. The tool also checks motion,
  completed timed frame counts, item and pass counts, the selected layout, the device identity and the reported work. It rejects software,
  virtual and unknown adapters. `clearPixels` and `textureBytes` are logical counts useful for explaining a change.

## Interpret the JSON

`--out DIR` selects the parent of a fresh run directory (default `out/gpu-climb`). Keep `report.json`, `plan.json`,
the frozen TSX sources and each sample's numbered arguments, native JSON and PNG directory. Exit 2 with `error`
means a check failed, including missing work or a pixel mismatch. A complete run exits 0.

- `candidate` requires a training median at least 5% lower and a maximum below the other minimum against both
  the incumbent and original policy. The control median may increase by at most 3% against each. Identical training
  work cannot advance a candidate. An earlier winner must beat the baseline again in each later round. The best qualifying training median wins.
- `keep` leaves the baseline in place when the run finds no qualifying change.
- `inconclusive` keeps the baseline if the one-minute load average before or after a trial exceeds the logical CPU count or a compared
  timing range spans more than 20% of its median. These are conservative screening thresholds. A low load
  average cannot rule out GPU contention, and Windows reports zero for this metric.

Before proposing any production change, apply the benchmark checklist. Inspect peak texture bytes and the full
ranges, profile the limiter separately and confirm on a broader end-to-end workload. This short experiment measures
native draw throughput on two inputs. It cannot establish a Studio playback or export speedup.

The policy and rejection tests run without a GPU, using `node --test test/bench-gpu.test.ts`.
