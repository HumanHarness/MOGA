# Compare two to four versions of a composition

## How to get to it

Open a composition, open History in the preview header and press Compare versions. Pick two to four versions in the order they should appear, then confirm. A single History row still opens the before and after of that change.

## Driving it with verify-moga

Run `nsh test --target web test/version-grid.test.tsx` from `studio/` against a disposable seeded project served on port 8790. The test writes four versions of a composition through `put_composition`, with different durations and frame rates. Check both light and dark pictures in `out/studio-nsh/`.

- Play, pause and seek to two seconds. All four clocks agree.
- Match progress. The versions now show different times at the same point in their respective durations.
- Press a picture to enlarge it, switch versions with the letters, then show all again. The playhead stays put.
- Reopen History and remove a version. Repeat to leave two. Exit comparison to return to the composition.

## Gotchas

- This compares pictures. Like the original before and after, the stages follow the playhead silently.
- Only versions that changed the open composition and its starting version appear. A version without that composition reports it missing.
- The group has no single change to accept, restore or undo. Its frames and element list have no before-and-after marks.

## TSX compositions in the Studio served by MOGA

Use a disposable project with the engine Wasm build available. Write the same composition twice with `put_composition` and its `tsx` field. Give the two versions visibly different colours and durations. Open its TSX tab and select both versions in History. Check the colours, each end time and the order. Select the starting version from before this composition existed and check for a missing picture there. Open a single History row and check the same two colours side by side.

Run `node --test test/history-list.test.ts test/engine-history.test.ts` to check the file names, deleted and missing sources, nested imports and source package hashes. The hosted web version and phone app cannot load a TSX comparison from the desktop engine server.
