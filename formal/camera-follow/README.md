# Camera follow

Run `pnpm verify:camera-follow` with Java on PATH (TLC 1.7.4, pinned by `formal/tlc.mjs`).
The bounded model has two cameras (b films, a is picked in the Studio), two layers (one placed by the cameras' depth),
four ways a camera's place is written (none, a number, keys, an offset written while following), one parked place per
camera, a parent switch, one saved revision, the Studio's last read of the file, which may be stale, and the frame
drawn with what it shows.

- `core/camera-follow.ts` plans a switch: following a layer parks the place whole and starts centred; stopping brings
  it back, or writes where the camera stands at the moment.
- `ops/registry/tsx-camera-follow.ts` writes it as one change (`move_camera { follow }`) after checking the layer
  exists now and the compiler takes it (`unknown-ref`, `measure-cycle`, `camera-follow-conflict`).
- `ops/registry/tsx-ops.ts` `checked` refuses an edit that would leave the file not compiling: a parent on a camera
  that follows, deleting the layer followed.
- `engine/format/src/format/follow.rs` draws the eye at a frame from a window ending at it, nothing kept between frames.

Invariants: `OffsetMeant` (a following camera's place is an offset written for it), `NoPlaceLoss` (a keyed place is
written or parked), `NoDangling`, `NoLoop` and `NoConflict` (the file compiles), `OnlySelected` (an edit changes only
the camera named), `ScrubIsPlay` (a frame scrubbed to shows what playing to it shows).

| config       | guard turned off                                    | breaks                  |
| ------------ | --------------------------------------------------- | ----------------------- |
| NotAtomic    | follow and the place taken off in one write         | OffsetMeant             |
| NoPark       | park the place while following                      | NoPlaceLoss             |
| PartialUndo  | undo restores the comment with the attributes       | NoPlaceLoss/OffsetMeant |
| StalePick    | check the layer against the file, not the view      | NoDangling              |
| Unchecked    | compile an edit before writing it (parent, delete)  | NoConflict/NoDangling   |
| Loop         | refuse a layer placed by the cameras' depth         | NoLoop                  |
| Parented     | refuse following on a camera carried by a parent    | NoConflict              |
| ActiveCamera | edit the camera by id, not the one filming          | OnlySelected            |
| Stateful     | work a frame out from the frame alone, not the last | ScrubIsPlay             |

Replay the registry with `FOLLOW_SEED=627 FOLLOW_STEPS=200 node scripts/tests.ts fast test/camera-follow-monkey.test.ts`,
and the Studio with `node scripts/test-kiko.ts --follow` (and `--dark`). Renames are not modelled: `core/tsx-edits.ts`
renames a followed layer in the camera's `follow` too, checked by `test/camera-follow.test.ts`. The spring itself is
the engine's closed form, checked against small steps in `follow.rs`'s tests.
