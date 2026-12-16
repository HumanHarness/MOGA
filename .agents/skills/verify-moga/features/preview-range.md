# Preview tabs around the playhead

Open a composition. Use the clock in the list heading to show only elements near the playhead. The adjacent arrow offers the current frame, symmetric windows, and independent before and after values in seconds. The preference belongs to this device. A numbered track stays when any of its elements overlap the window. A layer keeps its nodes. The timeline and the composition are unchanged.

Run `nsh test --target macos test/tab-range.test.tsx` in studio against an isolated server. The test creates and removes tab-range-demo, compares light and dark layouts, narrows to the current frame, moves across a cut, returns to the selected element, and restores the full list from an empty interval. Also open a TSX composition with timed layers and check that a retained layer keeps its expanded nodes. Compare tabs keep their own change filter.

Run `node scripts/tests.ts fast test/tab-range.test.ts` for frame boundaries, asymmetric ranges and preference recovery.

## Properties and track groups

Use an isolated project with engine/fixture/source/layers.tsx in compositions/. Run `nsh test test/preview-layout.test.tsx` from studio. For light and dark captures run `nsh test --target macos test/preview-layout.test.tsx`. Restore a layout that previously had Properties. Verify the preview column is the only inspector. Focus a number and add the first key over the play bar. Press the layer and node counts to isolate animated attributes, then restore the previous expansion. Remove the last key inline. Pick a chip on the play bar and verify the node opens and reflects the selected frame.

In the track example above, fold two tracks independently. Select a track by its name and check the switches stay closed. Open the switches with the sliders. Press the track's diamond count and check that only animated elements and their animated properties remain on that track. Focus a property and check the play bar. Clear the filter and check the element's time span opens its timing fields. Repeat the filter on one element and check its siblings remain visible. At narrow width check the property name, value and diamond remain reachable. Hide it with a time filter and widen the window again. Check that it keeps its fold state and the other tracks remain usable.

In a 312 px tab column, open a component with a numeric value of 12480.0. Check the fraction stays on the same line, the full value opens for typing and the diamond stays reachable. Run `nsh test --target macos test/video-sound-shots.test.tsx` with media/music.mp3 and media/talk.mp4. A sound element shows its own elapsed time and duration alongside its volume controls. A video with sound keeps its picture.

## Component switches, keyframes and layout wires

Run `node scripts/test-kiko.ts` from the repository root with the pinned nsh on PATH.
Add `--dark` for dark screenshots. The test starts a local server with a fresh copy of
`engine/fixture/projects/kiko`, edits acceptance and starts Studio again to verify it.
In out/studio-nsh check that changing slotOf from seat to end moves the avatar to the right.
After returning to seat, blink is off and yaw has keys at zero and one second. Check both
line and drift feed kiko in the graph. Compare the reopened preview at one second with
frame 30 of the saved composition rendered by moga-gpu.
