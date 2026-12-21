# Graph splice acceptance on Mac

Use a disposable copy of examples/tobs, with engine/fixture/source/layers.tsx copied to compositions/layers.tsx. Set MOGA_FILE_MANAGER=off. Use the pinned nsh fork and the native Studio. Record the branch SHA, macOS and nsh versions. Repeat in light and dark, recording the pointer and keys locally.

1. Open layers, select title and open its graph. Keep Draw and Shadow one column apart. Move Glow by its header until the pointer is over Draw → Shadow. Pause before releasing. Check that the plus sits above the translucent box. Release and check Draw → Glow → Shadow → Output. Check for overlaps. Compare both the TSX and the adjacent graph.json before and after ⌘Z, then ⇧⌘Z. The first undo must remove a newly created positions file.
2. Place Draw to the right of Shadow with space on the left. Put an unrelated box in a group beyond Shadow. Repeat the insertion on this reversed short wire. Check the group bounds and unrelated box coordinates against the saved positions. Repeat near the left edge and check that all boxes remain reachable.
3. Insert two effects in succession. Undo once and verify only the second insertion disappears on both copies of a synced project. Redo once, reload both copies and compare the chain and positions.
4. Start the same drag near an edge until the view scrolls. While the plus is visible, press Escape, keep moving, then release. Repeat with ⌘Tab away and back, and by closing the graph panel mid-drag. Check that the pan returns, the cue and draft disappear and no history entry is added. Reopen the panel and repeat ten times. The next drag should commit once and Escape should work in the palette.
5. Carry an effect from search over a compatible row, an incompatible row, a timeline lane, empty space and a wire. Record the cues. Release over empty space and repeat with Escape. Search should reopen with no edit.

Run node formal/graph-held/check.mjs with the cached TLC jar and the four fast tests graph-gesture, graph-layout, tsx-history and live-undo. Keep recordings local pending permission to publish.
