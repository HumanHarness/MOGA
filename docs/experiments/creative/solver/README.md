# Seeking a stateful Solver

A recorded swipe should still affect the particles after the pointer leaves. Asking for a frame in any order should give the same positions and velocities. This standalone Rust study exercises that requirement without a display or Cargo. It adds no TSX syntax.

Run from this directory with Rust 2021 or newer.

```sh
bin=$(mktemp /tmp/moga-solver.XXXXXXXX)
rustc --edition 2021 -D warnings --test solver.rs -o "$bin" && "$bin"
rustc --edition 2021 -D warnings -O --test solver.rs -o "$bin" && "$bin"
```

## What changes with time

- A seed initializes 24 particles once. Warm-up runs from a negative step to zero. Each 120 Hz step damps velocity by 127/128, applies a recorded impulse within 96 px, then moves the particle. A swipe at step s first shows at s+1. Position and velocity use integer units of 1/1024 px and 1/1024 px per step. Division truncates toward zero. Velocity is limited to 16 px per axis per step and positions saturate.
- Frame f at num/den fps reads step floor(f × den × 120 / num), with no interpolation. The frame function rejects zero rates and steps outside u32. In MOGA, use the local tick from engine/src/time.rs and Rate::new(120, 1).frame_at(tick). Keep the exact tick through time remapping.
- Each seek starts from the newest usable state among the cursor, eight FIFO checkpoints spaced at 60 steps, and the seeded origin. Editing step s keeps states through s and drops later states. Moving an impulse erases the old one and writes the new one. Changing seed or warm-up creates a new Solver.

## Evidence and limits

Six tests passed in debug and optimized builds. A forward run without checkpoints supplied the expected state for each of 1,009 steps visited in order, backwards and shuffled. Tests also cover repeated and fresh reads, fractional frame rates, impulse boundaries, seed, warm-up, edits and eviction. The reference shares the step function. A separate hand-calculated check covers one impulse at the boundary.

| Request in the ten-minute test              | Transitions replayed |
| ------------------------------------------- | -------------------: |
| Fresh seek to step 72,000 including warm-up |               72,015 |
| Back to 71,999                              |                   59 |
| Return to 72,000                            |                    0 |
| Edit impulse at 71,999 and read 72,000      |                   60 |

These are counts of loop iterations. No playback timing or GPU pixel comparison was measured. Memory for checkpoints is bounded. A distant seek after eviction can still replay from the origin. The recorded inputs grow with the gesture. This example accepts one impulse per step, has no particle births after initialization and holds between steps. Production needs input resampling with explicit rules for coincident swipes, cancellation and limits on cold work. If resampling uses neighbouring points, invalidate from the earliest changed resampled impulse.

## Handoff and baking

Keep the exact gravity and drag solution in engine/src/format.rs::particles for existing compositions. For history-dependent motion, isolate state per Solver instance and feed positions in stable index order to Instances. See docs/decisions/gpu-engine.md under the minimal core and docs/decisions/graph-view.md on Solver checkpoints.

For repeated distant seeks, bake a forward run into independently readable checkpoints. Key each by the Solver identity, algorithm revision, seed, warm-up, step size, upstream inputs through the preceding transition and step number. Persist positions and velocities with explicit byte order, bounds and checksum. Rebuild a damaged checkpoint from an earlier valid one. Keep these separate from engine/src/baked.rs RGBA frames, which cannot restore velocity. A final render can also bake pixels at its chosen frame rate. Invalidate all affected later pixels on edits. Disk persistence, preview, render and cross-device agreement remain untested.
