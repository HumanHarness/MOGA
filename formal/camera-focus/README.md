# Camera focus target

Run `pnpm verify:camera-focus` with Java on PATH (TLC 1.7.4, pinned by `formal/tlc.mjs`).
The bounded model has two cameras (b films, a is picked in the Studio), two layers, three ways a distance is written
(none, a number, keys), one parked distance per camera, one saved revision and the Studio's last read of the file,
which may be stale.

- `core/camera-focus.ts` plans a switch: following a layer parks a written distance whole; clearing brings it back.
- `ops/registry/tsx-camera-focus.ts` writes it as one change (`move_camera { focus }`) after checking the subject
  exists now and the compiler takes it (`unknown-ref`, `measure-cycle`, `camera-focus-conflict`).
- `studio/features/camera-focus.tsx` picks a subject from the tree it last read.
- `ops/registry/tsx-run.ts` `checked` refuses a delete that would leave a camera following nothing.

Invariants: `Exclusive` (never focusOn and focusDistance together), `NoKeyLoss` (a keyed distance is written or
parked), `NoDangling` and `NoLoop` (the file compiles), `OnlySelected` (an edit changes only the camera named).

| config         | guard turned off                                 | breaks              |
| -------------- | ------------------------------------------------ | ------------------- |
| NotAtomic      | focusOn and the distance in one write            | Exclusive           |
| NoPark         | park the distance while following                | NoKeyLoss           |
| PartialUndo    | undo restores the comment with the attributes    | Exclusive/NoKeyLoss |
| StalePick      | check the subject against the file, not the view | NoDangling          |
| DeleteFollowed | refuse deleting a followed layer                 | NoDangling          |
| Loop           | refuse a camera that follows one following it    | NoLoop              |
| ActiveCamera   | edit the camera by id, not the one filming       | OnlySelected        |

Replay the registry with `FOCUS_SEED=2001 FOCUS_STEPS=200 node scripts/tests.ts fast test/tsx-camera-focus-monkey.test.ts`,
and the Studio with `node scripts/test-kiko.ts --focus` (and `--dark`). Renames are not modelled: `core/tsx-edits.ts`
renames a followed layer in the camera's `focusOn` too, checked by `test/camera-focus.test.ts`. Geometry is left to
the engine's own `focusDistance` (`engine/format/src/format/cameras.rs`), which the tests compare with the view axis.
