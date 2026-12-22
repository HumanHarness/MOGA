# Preview tabs around the playhead

Open a composition. Use the clock in the list heading to show only elements near the playhead. The adjacent arrow offers the current frame, symmetric windows, and independent before and after values in seconds. The preference belongs to this device. A numbered track stays when any of its elements overlap the window. A layer keeps its nodes. The timeline and the composition are unchanged.

Run `nsh test --target macos test/tab-range.test.tsx` in studio against an isolated server. The test creates and removes tab-range-demo, compares light and dark layouts, narrows to the current frame, moves across a cut, returns to the selected element, and restores the full list from an empty interval. Also open a TSX composition with timed layers and check that a retained layer keeps its expanded nodes. Compare tabs keep their own change filter.

Run `node scripts/tests.ts fast test/tab-range.test.ts` for frame boundaries, asymmetric ranges and preference recovery.

## Properties and track groups

Use an isolated project with engine/fixture/source/layers.tsx in compositions/. Run `nsh test test/preview-layout.test.tsx` from studio. For light and dark captures run `nsh test --target macos test/preview-layout.test.tsx`. Restore a layout that previously had Properties. Verify the preview column is the only inspector. Focus a number and add the first key over the play bar. Press the layer and node counts to isolate animated attributes, then restore the previous expansion. Remove the last key inline. Pick a chip on the play bar and verify the node opens and reflects the selected frame.

In the track example above, fold two tracks independently. Select a track by its name and check the switches stay closed. Open the switches with the sliders. Press the track's diamond count and check that only animated elements and their animated properties remain on that track. Focus a property and check the play bar. Clear the filter and check the element's time span opens its timing fields. Repeat the filter on one element and check its siblings remain visible. At narrow width check the property name, value and diamond remain reachable. Hide it with a time filter and widen the window again. Check that it keeps its fold state and the other tracks remain usable.

## Component switches, keyframes and layout wires

Run `node scripts/test-kiko.ts` from the repository root with the pinned nsh on PATH.
Add `--dark` for dark screenshots. The test starts a local server with a fresh copy of
`engine/fixture/projects/kiko`, edits acceptance and starts Studio again to verify it.
In out/studio-nsh check that changing slotOf from seat to end moves the avatar to the right.
After returning to seat, blink is off and yaw has keys at zero and one second. Check both
line and drift feed kiko in the graph. Compare the reopened preview at one second with
frame 30 of the saved composition rendered by moga-gpu.

The isolated test also opens a second instance. Check blink and glassesColor have
two keys, with blink held through frame 29. Open the component from its graph box,
inspect rig/backplate and check the source line. Edit the shared y value, disconnect
and reconnect slotOf, then map drift.value to twin.yaw. After undo, redo and a fresh
launch at frame 30, twin reads 28 while the first instance still reads 32. Run
the same test with --dark. The parent picker must fit the short graph pane.

Run `node scripts/test-kiko.ts --mapping` in both themes. In the composition graph,
follow drift.value to twin.yaw and open its property. Replay the saved test chat's
proposal at frame 15, cancel, reverse the range, cancel and set the endpoint to 31.
Compare the original with the draft and apply. Turn the mapping into keys, undo,
follow the driver and reopen. Check the right avatar at frames 0, 15 and 30
(0, 15.5 and 31 degrees) while the left stays at -8. Inspect the flow screenshots
under out/studio-nsh and the saved mapped-kiko composition. The MCP and agent
tool contracts are covered separately by `node --test test/tsx-mapping.test.ts`.

For a numeric input on another instance, use two Kiko instances in the same
composition. Map drift.value (0 to 1) to kiko.yaw (0 to 28), then kiko.yaw
(0 to 28) to twin.yaw (0 to -32) with a quadratic curve. At 0.5 s check 14
and -8 degrees. Press Trace beside the control or in the composition graph.
Switch the chain to List and back. Press Quadratic on the connection from
kiko.yaw to twin.yaw. The middle node's curve menu
changes the response. Drag a Bézier handle and compare before applying.
Its sliders button edits the source instance, attribute and ranges in place.
For a new mapping use Map control in the graph toolbar.

Run `node scripts/test-kiko.ts --trace` and `node scripts/test-kiko.ts --fanout`
in both themes (add `--dark`). Check the control row, expand recording and
keyframes, drag the slider and cancel. At 0.5 s enter 0.75 and add a key.
The first case follows the chain above. The second automatically lists
three mappings from the same control, to kiko.yaw, kiko.pitch and twin.yaw.
Check 21, 9 and -18, then change just twin.yaw to Linear. Back in Trace
and after reopening, check 21, 9 and -24. Read back the saved composition
and check source keys at 0, 0.5 and 1 s. Inspect kiko-chain and kiko-fanout
captures in out/studio-nsh.

From a completed chat replay a link to twin.yaw at 0.5 s, a version diff
at that time and four explicitly pinned branches. Check that both sides
of the diff keep the requested time after loading and that later branch
edits do not change the linked versions. Run test/tsx-mapping.test.ts,
test/place-link.test.ts, test/call-touches.test.ts and test/engine-history.test.ts.

## Named controls on a Null

Run `node scripts/test-kiko.ts --controls` with the pinned nsh on PATH.
Use `--dark` for the second theme. In the composition graph open 控件.
Drag accent to yaw and check that neither the value nor the source changed.
Drag turn to both yaw inputs, accent to twin.glassesColor and autoBlink to
kiko.blink. Inspect the range on the first wire. Drag bias to the occupied
twin.yaw, inspect the sum and apply. Set turn to 24 and key it, toggle
autoBlink, set turn to 36 at one second, return to zero and disconnect the blink input.
Reopen the same project. Inspect both inputs on the expression and check
the compiled values (24 and 12 at zero, 36 and 24 at one second), colour
and switch. In dark mode type a factor of 0.5 on the second input so the
right instance reads 18 then 30. Cycle the axis of aim and add tempo. Look at out/studio-nsh/kiko-rig-*.
Run test/tsx-mapping.test.ts for the same operation through stdio MCP and
the default, compose and edit toolsets.

### Kiko camera orbit

Run `node scripts/test-kiko.ts --orbit` and repeat with `--dark`. In the real Studio,
seek from 0 to 1 s. The Null turns in Y while its depth scale changes the radius.
Drag the orbit tool, reopen, compare the saved frame, then seek to 2 s for the other
camera. Inspect the captures in out/studio-nsh/kiko-orbit-*. Verify at 3 s that the
original camera films again. For a manual parent edit, use the timeline parent menu
to preserve framing on a static rig. Choose Keep local values to retain animated keys.
Compare projected corners and world poses with test/tsx-camera-moves.test.ts.

### Kiko orbit about the point under the cursor (#1768)

Run `node scripts/test-kiko.ts --depth` and repeat with `--dark`. With the orbit tool on, the drag from the frame's
centre asks the stage once for the scene under the press (the hit a click picks by, `pointAt`) and writes one
`move_camera` with `about` there; the script checks it against `moga-gpu --serve`'s hit on the composition as it was,
then the Studio undoes it. Capture: out/studio-nsh/kiko-depth-light-orbit.png. Run test/orbit-under-cursor.test.ts for
the operation: the point stays under the press after the orbit, the camera's own point (over the empty corner) carries
it away, and camera_rig reads back the pose move_camera answered. An agent passes the same `about` (in the camera's
container, as camera_rig reads the pose); the late and out-of-order answers are `formal/frame-gesture` AboutIsOwn and
test/frame-gesture.test.ts.

### Kiko camera cuts

Run `node scripts/test-kiko.ts --multi` and repeat with `--dark`. Select orbit under detail at frame 45,
edit its lens to 780 px (26 mm in dark), jump to the cut at 60 and undo. Check the blur switch retains
120 degrees, fold Transform and Lens, change camera order, trim detail and undo. Reopen the project
and step to the gap. Compare 29/30, 59/60 and 89/90 against the orbit, detail and camera-free frames.
Run test/tsx-camera-moves.test.ts for the corresponding operation and timeline assertions.

### Kiko camera path

Run `node scripts/test-kiko.ts --path` in both themes (add `--dark`). Select orbit while detail films.
Expand Transform, switch target → path, undo and check the target returns. Switch to manual and compare
frame 15 with path enabled. Reopen, seek to frame 60 then back to 15. Check the movie camera mark and
red label in the layer rows, along with the dimmed span from 30 to 60. Capture files under out/studio-nsh/kiko-path-*.
Read the same Camera through get_composition by id in the external client and Design, Compose and Edit, after each writes `orient="path"` into the file.
Compare local.orient and world.forward, and reject simultaneous orient and target.

Run `pnpm verify:camera` for the bounded TLA+ model (formal/camera) and
`CAMERA_SEED=1641 CAMERA_STEPS=300 node scripts/tests.ts fast test/tsx-camera-monkey.test.ts`
for registry and Studio edit replay. The action set and invariants are in that test.

### Drawing shapes in the preview

In a TSX layer composition, seek to one second. Press Q, drag a rectangle and release.
Use the shape menu to repeat with an ellipse, polygon and star. Draw a second star.
Check that each drag adds one layer at the playhead with its anchor at the centre
of the drag. Turn the rectangle and check that its centre stays put. Undo the turn.
Check that all five shapes remain visible after reopening. Press Escape during a drag
and release. Nothing should be added.
Undo once and check that only the second star disappears. Seek before one second
and check that none of the new shapes are drawn.

Run `nsh test --target web test/shape.test.tsx` in studio for the gestures.
Run `SEED=2306 STEPS=240 node scripts/tests.ts fast test/shape-tool-monkey.test.ts`
for the saved layers, frame boxes and undo. Run `node formal/shape-tool/check.mjs`
for all four choices and two releases with writes and stage frames still pending.
Run `test/studio-preview-transform.test.ts` on the built web Studio to check that
a released shape stays visible through a delayed refresh and a cancelled second drag.
