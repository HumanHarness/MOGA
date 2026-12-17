# Camera edits and cuts

Run `pnpm verify:camera` with Java on PATH. The repository runner pins TLC 1.7.4.
The bounded model covers two cameras, three frames around a cut, two trim points,
both layer orders, independent off switches, three orientations and one saved revision.
The active camera comes from the stack. A mode change addresses the selected id,
including when it is hidden or another camera films. Undo exchanges the two revisions.

- `engine/format/src/format.rs` and `engine/format/src/format/cameras.rs` select a camera on half-open intervals.
- `studio/features/timeline-depth.tsx` picks layers and seeks between cuts.
- `studio/features/camera-values.tsx` and `studio/features/tsx-transform-3d.ts` send one edit for a switch.
- `ops/registry/tsx-edit-elements.ts` and `ops/tsx-nodes.ts` apply changes by id.
- `ops/registry/tsx-camera-moves.ts` reads the evaluated view from the same camera plan.

WrongCamera deliberately edits the live layer. At frame 1, b films and a is selected.
Switching a to path must leave b unchanged. BothModes deliberately leaves a target on
a layer when switching to path. Each control must fail its named invariant.

The model abstracts numeric edits and geometry. Replay the registry and the Studio
attribute builder with `CAMERA_SEED=1641 CAMERA_STEPS=300 node scripts/tests.ts fast test/tsx-camera-monkey.test.ts`.
Each shuffled deck covers the action set. A changed file is undone and redone after
each edit. A refused edit must leave the exact text intact. The real Studio journey
`node scripts/test-kiko.ts --path` adds shuffled orientation changes and seeks in the
native controls. Repeat with `--dark` for another order. Rust checks the geometry in
`engine/format/src/format/camera_path.rs` via the tests in `cameras.rs`.
No assertion here covers arbitrary project sizes, collaboration races or all possible numeric paths.
