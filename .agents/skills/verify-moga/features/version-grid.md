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

- At original speed only the version marked with the speaker plays its mix. Compare two versions with distinct audio elements. Switch focus while playing, mute and unmute, scrub, pause and exit. Check the previous mix stops and each new one starts at that version’s clock. Match progress and time outside the selected version are silent. The original before and after stays silent.
- A crossed speaker marks a muted or unavailable mix. TSX comparison plays literal project media at normal speed, including timed groups. Dynamic placements or levels and imported components are omitted.
- Only versions that changed the open composition and its starting version appear. A version without that composition reports it missing.
- The group has no single change to accept, restore or undo. Its frames and element list have no before-and-after marks.
