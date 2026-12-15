# Preview tabs around the playhead

Open a composition. Use the clock in the list heading to show only elements near the playhead. The adjacent arrow offers the current frame, symmetric windows, and independent before and after values in seconds. The preference belongs to this device. A numbered track stays when any of its elements overlap the window. A layer keeps its nodes. The timeline and the composition are unchanged.

Run `nsh test --target macos test/tab-range.test.tsx` in studio against an isolated server. The test creates and removes tab-range-demo, compares light and dark layouts, narrows to the current frame, moves across a cut, returns to the selected element, and restores the full list from an empty interval. Also open a TSX composition with timed layers and check that a retained layer keeps its expanded nodes. Compare tabs keep their own change filter.

Run `node scripts/tests.ts fast test/tab-range.test.ts` for frame boundaries, asymmetric ranges and preference recovery.

## Properties and track groups

Use an isolated project with engine/fixture/source/layers.tsx in compositions/. Run `nsh test test/preview-layout.test.tsx` from studio. For light and dark captures run `nsh test --target macos test/preview-layout.test.tsx`. Restore a layout that previously had Properties. Verify the preview column is the only inspector. Focus a number and add the first key over the play bar. Press the layer and node counts to isolate animated attributes, then restore the previous expansion. Remove the last key inline. Pick a chip on the play bar and verify the node opens and reflects the selected frame.

In the track example above, fold two tracks independently. Select a track by its name and check the switches stay closed. Open the switches with the sliders. Press the track's diamond count and check that only animated elements and their animated properties remain on that track. Focus a property and check the play bar. Clear the filter and check the element's time span opens its timing fields. Repeat the filter on one element and check its siblings remain visible. At narrow width check the property name, value and diamond remain reachable. Hide it with a time filter and widen the window again. Check that it keeps its fold state and the other tracks remain usable.
