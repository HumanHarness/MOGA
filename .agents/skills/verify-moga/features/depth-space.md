# Depth space: elements at a z, a camera with a lens (element "@camera"), focus pulls, shared nested compositions

## Sub-features

- A camera with a `lens` draws every element in perspective at its `z` (higher is nearer), nearer over farther whatever the element order.
- `aperture` blurs as a lens does, away from `focus`; `focus: "@<element>"` follows that element; a `focus` keyframe from `"@a"` to `"@b"` is a pull.
- The camera's `z` pushes in (lower) and pulls back, with parallax; an element passing the camera fades out.
- `"space": "shared"` on a nested composition puts its elements into the outer composition's space.
- Lint: `depth/focus-unknown`, `depth/shared-look`; render lint skips out-of-focus elements and elements at clearly different depths.
- A camera without a lens paints exactly as before.

## How to get to it (user POV)

Ask the agent for a shot that flies through depth, or edit the camera from the CLI as element `@camera` with `edit-elements` (props and keyframes); play it in the Studio preview, which is the stage that renders.

## Driving it with verify-moga

1. `node cli/moga.ts lint depth --project examples/depth` (data and render rules; only `review` findings expected).
2. `MOGA_JSON_STAGE=1 node cli/moga.ts still depth --t 0.5 --project examples/depth` and at 3.5, 6, 8, 9.6, 11.9: the title sharp, then the far card in focus, the title rushing past soft, the card passing between the stat cards, the caption in focus.
3. On a copy: `edit-elements --composition depth --elements '[{"element":"@camera","props":{"lens":1000},"keyframes":{"focus":[{"t":5,"v":"@title"},{"t":5.6,"v":"@reach"}]}},{"element":"shot1","space":"shared"}]'`, then `get-composition` shows `camera.anim` with `"to": "@reach"`; a focus on a missing element is refused.
4. `node --test test/depth.test.ts test/depth-render.test.ts`.
5. In a 1920 × 1080 TSX composition, put an unsized `<Group>` inside `<Group id="box" x={100} y={100} w={400} h={300} clip>`.
   In the inner group put a `<Camera>` and an 80 × 80 red square, both at (200, 150). Check a still at frame 0 with
   and without `lens={600}`. The square should be centred at (300, 250) in both. Remove `clip` and check again.
   The engine tests in `engine/format/tests/camera_frame.rs` also check a turned camera and fixed elements.
6. In a 640 × 360 TSX composition at 30 fps, centre a camera and a 100 × 60 rectangle at (320, 180).
   Key `zoom={[{at:0,value:1},{at:2,value:4}]}`. At frames 0, 30 and 60 check widths of 100, 200 and 400 px
   against the camera rig, value and box probes. Delay the camera inside a group and repeat on its own clock.
7. Add `lens={600} aperture={40} focusOn={ref("subject")}` and move the subject in depth. Compare its edges
   to the sharp frame with aperture zero and turn the camera to check view-axis distance. Check the compiler
   rejects a missing subject, a cycle and a simultaneous `focusDistance`. Run `cargo test --manifest-path engine/Cargo.toml -p moga-format --test camera_frame` and `cargo test --manifest-path engine/Cargo.toml --test camera_focus`.
8. Pick a focus target (issue 2001). In a copy of `engine/fixture/projects/kiko`, open `depth`, pick the `detail`
   camera and open its 镜头 group: choose `card` under 对焦目标, check 跟随 card and the distance at the playhead,
   定位目标, then 无（手动距离）. A keyed `focusDistance` is parked in a `moga-parked` comment while a target is
   followed and comes back whole. Over CLI, HTTP and MCP: `move_camera { composition, camera, focus: "card" | null | 900 }`
   and `camera_rig { composition, cuts: true, camera, at }` (`focus.px`, `notes`). The camera's `world` never changes.
   Repeatable: `node scripts/test-kiko.ts --focus` (also `--dark`), `node scripts/tests.ts fast test/camera-focus-surfaces.test.ts`,
   `pnpm verify:camera-focus`.
9. Camera follow (issue 627): give a 640 × 360 composition a moving `<Rect id="carrier">` and `<Camera id="cam" lens={600} />`.
   `move_camera { composition, camera: "cam", follow: { on: "carrier", bounce: 0.2, duration: 0.6 } }`, then
   `camera_rig { composition, cuts: true, at }` at several times: `follow.eye` = `follow.point` + `offsetNow`, at rest on
   the carrier at the start, trailing it while it moves, settling after it stops; the same in any order of `at`.
   `follow: null` brings the camera's earlier place back. Run `pnpm verify:camera-follow`,
   `node scripts/tests.ts fast test/camera-follow.test.ts test/camera-follow-monkey.test.ts test/camera-follow-surfaces.test.ts`,
   `cargo test --manifest-path engine/Cargo.toml -p moga-format --lib follow`, and `node scripts/test-kiko.ts --follow` (and `--dark`).

## Gotchas

- `z` in a depth space is px (hundreds to thousands); in a flat composition it is a small stacking number. A document only becomes a depth space when its camera gets a lens.
- A shared nested composition's own camera, ground, transition and adjustment elements are not drawn.
- An adjustment element still grades what is before it in element order, not by depth.

## Gestures on the frame (#1801)

One gesture has the frame at a time (`studio/features/frame-gesture.ts`). Run `pnpm verify:frame-gesture` and
`node scripts/tests.ts fast test/frame-gesture.test.ts` (replay one walk with `FRAME_SEED=<n> FRAME_STEPS=<n> FRAME_TRACE=1`).
In the native Studio on a copy of Kiko with `depth` and a copy of it (same ids) open in two tabs, with a camera tool on:
an Alt + middle pan let go away from the frame, a left press during it, Alt + wheel then another tab before it rests,
a text double clicked and typed then another tab, Escape during a drag or before the wheel rests, an undo during a
pan. Expect no camera or words drawn on the other tab, one history row per gesture in the composition it began on,
nothing written after Escape, and the same file after a save and reopen.

## TSX layer depth

In a copy of `engine/fixture/projects/kiko`, open `depth`. Expand the card's properties and use the cube
on its row or in the timeline's 3D column. In 2D verify one rotation. In 3D verify X, Y, Z and origin Z.
Undo, redo, seek into the gap at 1.5 s and reopen. Compare the keyed turn and flat caption. The repeatable
macOS journey is `node scripts/test-kiko.ts --depth` (also `--dark`). Read `element_params` on the card at
0, 1.5 and 2 s over CLI, HTTP and MCP. Expect camera, default-50mm and camera. The gap stays in `camera_rig`.
