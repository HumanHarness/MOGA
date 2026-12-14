# Compare two to four compositions or versions

## How to get to it

Open a composition, open History in the preview header and press Compare versions. Pick two to four versions in the order they should appear, then confirm. A single History row still opens the before and after of that change.

An agent can open the same grid with `show_in_studio`. Pass `compare` with two to four distinct sources in display order. Each names a composition in the project, optionally its full version id from `history` and a short title. Leave out the version to use the latest commit when it holds the current file. A file with unsaved changes or no recorded version is shown live as `now`.

## Driving it with verify-moga

Run `nsh test --target web test/version-grid.test.tsx` from `studio/` against a disposable project created with `node scripts/studio-seed.ts --plain --version-grid`. Check the server address and project before starting. The seed writes four versions of a composition through `put_composition`, with different durations and frame rates. Check both light and dark pictures in `out/studio-nsh/`.

- Play, pause and seek to two seconds. All four clocks agree. Each row shows its own length on the same scale.
- Choose Independent. Drag different rows to different moments. Moving one leaves the others still.
- Align playheads. The four markers meet and the pictures stay put. Seek half a second later. All clocks advance by half a second. Choose Same second again to drop the offsets.
- Match progress. The versions now show different times at the same point in their respective durations.
- Press a picture to enlarge it, switch versions with the letters, then show all again. The shared playhead stays put. In Independent, switching brings back each version’s own position.
- Reopen History and remove a version. Repeat to leave two. Exit comparison to return to the composition.

For the agent path, open an isolated copy of Tobs in the Studio. Check the actual connected server and project before any test writes. Run the following command, then repeat the call through HTTP and MCP with the same arguments.

```sh
node cli/moga.ts show_in_studio --project "$RUN/project" --compare '[{"composition":"teaser-slash"},{"composition":"teaser"}]' --t 2 --json
```

Check the order, the resolved versions and both clocks at two seconds. Give one source a version from History and repeat. An unknown composition, a version missing that composition or a duplicate pair must fail without replacing the previous request in `out/show.json`. Check that History is unchanged.

## Gotchas

- At original speed only the version marked with the speaker plays its mix. Compare two versions with distinct audio elements. Switch focus while playing, mute and unmute, scrub, pause and exit. Check the previous mix stops and each new one starts at that version’s clock. Match progress and time outside the selected version are silent. The original before and after stays silent.
- A crossed speaker marks a muted or unavailable mix. TSX comparison plays literal project media at normal speed, including timed groups. Dynamic placements or levels and imported components are omitted.
- In the History picker, only versions that changed the open composition and its starting version appear. A version without that composition reports it missing.
- The group has no single change to accept, restore or undo. Its frames and element list have no before-and-after marks.

## TSX compositions in the Studio served by MOGA

Use a disposable project with the engine Wasm build available. Write the same composition twice with `put_composition` and its `tsx` field. Give the two versions visibly different colours and durations. Open its TSX tab and select both versions in History. Check the colours, each end time and the order. Select the starting version from before this composition existed and check for a missing picture there. Open a single History row and check the same two colours side by side.

Run `node --test test/history-list.test.ts test/engine-history.test.ts` to check the file names, deleted and missing sources, nested imports and source package hashes. The hosted web version and phone app cannot load a TSX comparison from the desktop engine server.

For a cold start, give the disposable project just one TSX composition and save four versions of it with different durations. From `studio/` run `nsh test --target web test/tsx-history-grid.test.tsx`. The first press on History must offer comparison without opening a chat first. Open four versions, exit and reopen History. It should show the list again.
