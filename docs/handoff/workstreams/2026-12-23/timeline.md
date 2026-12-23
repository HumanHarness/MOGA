# Handoff: timeline clips (#2349), its follow-ups, and export sound (#2392)

Target branch: `feature/wgpu`. Read `AGENTS.md` first.

## #2349: clips past the end, and what a dragged clip shows after release

https://github.com/HumanHarness/MOGA/pull/2349, branch `fix/timeline-past-end-halves`, head `0edda6787472f34a88693702e1f8588fe747cfb0`, contains trunk `4b9c38275`.

**Goal.** Clips dragged past the composition's end stay reachable, and the clip-halves setting (upper half overwrites, lower half inserts) is remembered. A released clip and its keyframes never flash back, are never drawn moved twice, and no value is written at a guessed time. Part of https://github.com/HumanHarness/MOGA/issues/2316.

**State.** Draft, mergeable, review and CI passed. It waits only for the owner's word to merge.

**What is verified.**

- Full pre-push hook at this head: 3,933 tests, 0 failures. CI is green.
- Five independent reviews. The last found nothing that has to change before the merge, and compared the PR with trunk: no data lost, nothing written wrong, nothing clearly worse.
- Real mouse on Windows, 60 fps recordings, at `548594994`: moving, overwriting, inserting, changing track, a new track, keyframes following, trimming the upper half, the setting kept over a restart, and another session moving clips at the same time.
- The curve panel staying open through an insert, an overwrite and a cut was checked in the real timeline interface without a window, not with a mouse.

**Not checked at this head with a real mouse:** the curve panel, an insert, a change of track, and the notice when a second drag is given up. How to run them: "Real-mouse acceptance" in [windows-wgpu.md](windows-wgpu.md).

**Traps.**

- For up to two seconds after a release that inserts, overwrites or ripples, old rows and values are still shown.
- When values are late or unreadable, the keyframes of all other clips disappear until read. This is deliberate. A row alone cannot tell a moved clip from a trimmed one, so do not fill them with estimates.
- The rules are in `docs/decisions/timeline.md` §6 and modelled in `formal/timeline-held/MoveHandover.tla`. Change code, model and tests together.
- No source file may exceed 800 lines, which is why the tests are split into `test/panel-handoff.test.ts`, `test/panel-landings.test.ts` and `test/panel-rig.ts`.

## Timeline problems to fix next

Found while accepting #2349. Trunk has them too, except where noted.

| Order | Issue                                            | What a person sees                                                                                                                                                                                                                              |
| ----- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | https://github.com/HumanHarness/MOGA/issues/2457 | A clip dragged again right after its release loses the second move                                                                                                                                                                              |
| 2     | https://github.com/HumanHarness/MOGA/issues/2450 | After a composition file is changed outside MOGA, every drag is refused until a write goes through MOGA. Not yet tried without #2349; the check that refuses is on trunk. https://github.com/HumanHarness/MOGA/pull/2445 touches the same check |
| 3     | https://github.com/HumanHarness/MOGA/issues/2458 | A value being typed when the timeline refreshes is lost                                                                                                                                                                                         |
| 4     | https://github.com/HumanHarness/MOGA/issues/2451 | Escape does not cancel a drag, though `docs/decisions/timeline.md` §6 says it does                                                                                                                                                              |
| 5     | https://github.com/HumanHarness/MOGA/issues/2460 | Keyframe rows close when a clip changes track                                                                                                                                                                                                   |
| 6     | https://github.com/HumanHarness/MOGA/issues/2461 | A lower-half drop into free space is refused, with a misleading reason. Whether to leave a gap instead is the owner's decision                                                                                                                  |
| 7     | https://github.com/HumanHarness/MOGA/issues/2459 | A clip flashes for 2–4 frames after its left edge is trimmed by the lower half                                                                                                                                                                  |
| 8     | https://github.com/HumanHarness/MOGA/issues/2427 | A `<Group>` without `start` jumps on release                                                                                                                                                                                                    |
| 9     | https://github.com/HumanHarness/MOGA/issues/2434 | A value set right after a drop can be written at the old time                                                                                                                                                                                   |

Smaller ones without an issue:

- `valuesNow` in `studio/features/timeline-rows.ts` checks the project but not the composition. A value typed while a move takes over 2 s, followed by a switch to another composition with a clip of the same name, is written with that composition's start time.
- The notice that a drag was given up says the clip was changed elsewhere, though it may be the person's own last move. It can also appear when the panel is closed during a drag after a refresh. Take both with 2457.
- `valuesNow` waits for the moves pending when it is called, not for one that starts during the wait.
- A clip whose head was just trimmed by another clip's move, dragged at once while its values cannot be read, may show its keyframes at the old place.
- When both reads of a clip's values fail, they stay hidden until the next refresh or until the clip is picked again.
- An open curve is read again in another composition that has a clip of the same name, so its panel may appear there.
- The keyframe count button at a clip's lower right cannot be clicked while the lower half zone is on.
- While text or a shape is dragged in the preview, the numbers in the panel and the timeline keep the old value until the edit is saved. Not compared with trunk.
- The selection toolbar stays at the old place after a clip changes track, and over the node graph. Not compared with trunk.

Tests to add: in `test/panel-landings.test.ts`, a clip with an open curve whose second half is covered, and one cut by an insert (about 10 lines; both passed in a probe). Nothing guards `curve-area.tsx` calling `letGoCurve`, an ordinary refresh reading clips with an open curve, `if (!p) return false` in `held-key.ts`, or the check that the clip is really held.

## #2392: exports with sound can lose the last one or two frames

https://github.com/HumanHarness/MOGA/pull/2469, branch `fix/sound-mux-frames`, head `effdc59f83f6a63e53ea7833f5cef11e6085d7ee`, draft, contains trunk `b4c898dec`.

**Goal.** An export with sound contains every picture frame or fails with an error. It is never delivered incomplete.

**What is verified.** FFmpeg's `-shortest` ends the output when the sound finishes first and drops queued picture packets, still exiting 0. With the picture input slowed, 17 of 20 runs lost frames; ending the sound with `atrim` lost none in 20. The fix does that in `ops/sound-mix.ts` and compares packet counts before it replaces the file. Full pre-push hook: 3,879 tests, 0 failures.

**What is left, in order.**

1. Merge trunk, independent review, CI.
2. A Windows engine export at an AAC rate other than 96, 128, 160 or 192 kbps. That route was never run on Windows.
3. Merge, then tick the issue's checklist with evidence.

**Traps.** Do not bring `-shortest` back to trim long sound. The new tests put shell scripts in FFmpeg's place, so they are skipped on Windows. macOS and Linux engine exports write sound inside the encoder and never use this command.

## Loose ends

- https://github.com/HumanHarness/MOGA/issues/2354 is still open although its fix, #2361, is merged. Check its checklist and close it if complete.
- The hook sometimes reports "incomplete report" for one test file and reruns it (seen with `ops`, `presets`, `tsx-open`, and three times with `node-edits`, on three unrelated branches, so it deserves a look of its own). No test failed in those runs. The cause is unknown.
- https://github.com/HumanHarness/MOGA/issues/2465: the live agent tests sometimes time out together in CI. A rerun of the same commit passed.
