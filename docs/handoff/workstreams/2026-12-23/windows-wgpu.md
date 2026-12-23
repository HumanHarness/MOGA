# Handover: wgpu desktop against v0.3.0 on Windows

State on 22 December 2026, 23:30 UTC.

## Start here

| Order | Work                                                                                                                                                                                                             | Where it can be done                                 |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| 1     | Review and merge https://github.com/HumanHarness/MOGA/pull/2477, then write part B (single-thread compression of small page frames)                                                                              | Code and unit tests: cloud. Acceptance: real Windows |
| 2     | Optional: real-mouse checks for https://github.com/HumanHarness/MOGA/pull/2349 at `0edda6787`                                                                                                                    | Real Windows only                                    |
| 3     | Measure paused preview memory again now that the memory hints are merged (https://github.com/HumanHarness/MOGA/issues/2403)                                                                                      | Real Windows only                                    |
| 4     | Page server that does not end (https://github.com/HumanHarness/MOGA/issues/2404), slow opening (https://github.com/HumanHarness/MOGA/issues/2401), late proxy (https://github.com/HumanHarness/MOGA/issues/2402) | Measuring: real Windows                              |
| 5     | The full comparison again (https://github.com/HumanHarness/MOGA/issues/2405), after the above has landed                                                                                                         | Real Windows only                                    |

https://github.com/HumanHarness/MOGA/issues/2396 has a branch already, see below. Continue that one.

Goal of the whole line of work: the wgpu version (`feature/wgpu`) must open, preview and export at least as fast as v0.3.0 and use no more memory. Two decisions by the owner bound the solutions: CEF stays, because code layers must render as in a browser, and the preview engine and the export engine stay separate processes, so several projects and exports can run at once.

## Read this first: timing on the Windows test machine

- That machine freezes as a whole for 1–14 s, sometimes up to 27 s. During a freeze no process can finish exiting. It is not caused by MOGA as far as is known (https://github.com/HumanHarness/MOGA/issues/2425).
- Run a probe beside every timed test: start a tiny process four times a second and record how long each takes to exit. Throw away and repeat every sample that overlaps an exit slower than 1 s. Report how many were thrown away.
- The probe, in Python. A last column above 1.0 is a freeze:

```python
import subprocess, threading, time
def one():
    t = time.time()
    p = subprocess.Popen(['C:/Windows/System32/where.exe', '/Q', 'where.exe'], creationflags=0x08000000)
    p.wait()
    print(t, round(time.time() - t, 3), flush=True)
while True:
    threading.Thread(target=one).start()
    time.sleep(.25)
```

- Four efficiency cores are kept full by other software. Pin both sides of a comparison to the other cores.
- Alternate the two versions (AB, BA) and report medians with ranges.
- Figures from before 22 December 2026, 14:50 UTC were taken without the probe. Medians from alternating runs still hold; the longest single times may be freezes.
- Must be measured on a real Windows machine with a GPU: everything about process exit, console windows, CEF children, video memory, driver timeouts, background CPU priority and the desktop window. A cloud Linux machine can only run the unit tests and type checks.

## https://github.com/HumanHarness/MOGA/issues/2336 The wait after an export

**Goal.** An export returns within about 3 s of the engine's last frame, however it was started.

**State.** The causes are measured. The fix has four parts:

- **A. Start `moga-gpu` with `windowsHide: true`** in `ops/engine-draw.ts`, `ops/engine-session.ts` and `server/pages.ts`. Written, on branch `fix/export-end-2336`.
- **B. Compress small page frames on one thread** in `baked::encode`. Not written. Keep the same chunks, so the file stays byte-identical. Choose the size limit by measuring.
- **C. Bound the page frame queue and count it in the memory budget.** Belongs to https://github.com/HumanHarness/MOGA/pull/2386, not to this branch.
- **D. Return at the engine's exit.** The engine prints `moga-gpu: done` on stdout and stderr once the film, the page frames and CEF are finished, if `MOGA_DONE` is set. `ops/engine-run.ts` then returns at `exit`. Any other ending waits for `close`, as before. Written, on the same branch.

**What was checked on the branch.** Formatting, lint, types and the engine build pass at `311d1623f`, and so do `test/engine-run.test.ts` and `test/engine-draw.test.ts` (4 cases of the latter need a Unix script and were skipped).

**It is on the remote** at `05bd27e2e780c221b82954bd293c53fc156dd53a`, draft https://github.com/HumanHarness/MOGA/pull/2477, after the full pre-push check on a Linux machine. The full pre-push check could not finish on the Windows test machine: the test suites timed out and the UI check failed. At the same time that machine needed up to 20 s to end a process. The failures I looked at concern video proxies, stills and time limits. I did not trace each one, so do not take the suites as passed.

`test/engine-session.test.ts` has one unreliable case there, "a still stopped part way…": with the change it failed in 5 of 9 runs and a sixth hung; without the hidden window it failed in 3 of 3. It fails because Windows has not reported the killed engine's exit after 20 s.

**What is verified.** 5 s 1080p30 film, one Html layer, nothing cached, at `5399adc3f`. Mean seconds from the engine's report to the export returning:

| Started from                   | Exports | Whole wait | Machine freeze | Saving page frames | Exit to pipes closed | Rest |
| ------------------------------ | ------- | ---------- | -------------- | ------------------ | -------------------- | ---- |
| An agent's shell               | 32      | 13.7       | 2.1            | 9.6                | 1.5                  | 0.4  |
| Same, compressed on one thread | 32      | 3.7        | 0.9            | 0.0                | 2.3                  | 0.5  |
| Hidden window                  | 12      | 4.6        | 1.5            | 0.0                | 2.5                  | 0.7  |

- With `windowsHide` the page frame writer needed 0–1 ms after the report in 4 of 4 runs, against 10–36 s in 4 of 4 without.
- The MP4 could be renamed the moment the engine exited in 116 of 116 exports, so D is safe for the film.
- The branch's own timing after A and D is **not** measured. "About 3 s" is inferred from the table.

**What is left, in order.**

1. Independent review and CI for the draft pull request.
2. Write B, with a test that one thread and several give identical bytes.
3. On real Windows: ten exports each from no console, a hidden console and a terminal, with the probe. Each file can be renamed at once, no `moga-gpu` process is left after 10 s, and a second export reads every kept page frame.
4. Check that C landed in the PR above, by exporting a page that covers the whole frame. An unbounded queue once peaked at 900 MiB, against 471–478 MiB normally.

**Traps.**

- Do not kill CEF's children to end sooner. Killed children stayed listed for a median of 35 s and 101 s in two sets, against 1–4 s after CEF's normal shutdown.
- Stopping the children from inheriting the pipes did not help: 10 of 16 exports still waited over 1 s, against 8 of 16.
- Why threads start so slowly without a console is unknown. It is not needed for the fix.
- The slow case shows only when the engine inherits an agent's console or has none. From a normal terminal everything looks fine.

## https://github.com/HumanHarness/MOGA/issues/2404 A page server that does not end

**Goal.** No page server is left a few seconds after the app closes or the server is stopped.

**State.** Measured, not explained, nothing written.

**What is verified.** Stopped the normal way, by closing its input: three of nine runs ended after 8.0, 25.2 and 26.5 s, and six had not ended after 30 s. It happens on Vulkan and DX12, without the app. These runs had no freeze probe.

**What is left, in order.**

1. Repeat with the probe.
2. Compare today's ending, which kills CEF's children and exits, with CEF's normal shutdown. In exports the killed children were the ones that stayed. That this is the cause here is a guess.
3. If confirmed, use the normal shutdown with a time limit.

**Traps.** Keep it apart from the fix for the export wait. A process still listed is not always still running: it may be held by a freeze.

## https://github.com/HumanHarness/MOGA/issues/2405 The overall comparison

**Goal.** A repeatable comparison in which wgpu is no worse on any row.

**State.** One valid set, five alternating pairs, v0.3.0 (`9f7246fe0`) against wgpu (`03a8dd504`). Newer wgpu commits are not covered.

| Median                            | v0.3.0             | wgpu                            |
| --------------------------------- | ------------------ | ------------------------------- |
| Private memory, paused preview    | 696 MB             | 1217 MB                         |
| Peak video memory, paused preview | 126 MB             | 525 MB                          |
| Peak private memory, export       | 2444 MB            | 1935 MB                         |
| Peak video memory, export         | 185 MB             | 895 MB                          |
| Export of a 4 s film              | 10.4 s (10.1–14.0) | 9.1 s (8.2–26.6), no conclusion |
| Open to stage ready               | 5.0 s (4.8–6.8)    | 10.2 s (9.5–10.5)               |

**What is left, in order.**

1. Land the fixes listed in the issue.
2. Make both versions start playback at frame 0. v0.3.0 started at frame 60, so playback cannot be compared yet.
3. Run five pairs again on the newest `feature/wgpu`, with the probe. Add a longer film with more tracks.

**Traps.** The wgpu app opens the system's folder dialog when an export starts; the test build has to skip it. Only two of the five wgpu runs passed every check, because of leftover page servers.

**Rebuilding the comparison without the original kit.** The scripts are only on the Windows test machine. What they do:

1. Build v0.3.0 and the wgpu commit as NSH test hosts, each with a changed `studio/features/folder.ts` that returns a fixed folder.
2. For each run, use a new project and a new MOGA home: 4 s of 1080p30 H.264, a WAV, and a 640×180 local Html layer.
3. Pin the app, its children and the sampler to the same cores.
4. Open, wait for `stage-ready`, stay paused, play once, export, close.
5. Sample the whole process tree: private memory, and video memory per process from the Windows GPU counters.
6. Check the picture, the sound, the MP4's frame count and that no process is left.
7. Alternate A and B five times. Report medians and ranges.

## Status of the related issues

**https://github.com/HumanHarness/MOGA/issues/2401 Opening takes twice as long.**

- State: open, not profiled. The app process used 9.2 s of CPU before the stage was ready, against 2.0 s, so it is work and not waiting.
- Next: a CPU profile from process start to `stage-ready`, then the largest part first. Measure an installed release build too.
- Trap: the first 3.2 s against 1.9 s include the NSH test runner.

**https://github.com/HumanHarness/MOGA/issues/2402 A late proxy keeps more video memory.**

- State: open, measured, nothing written. A 1080p source against 720p costs 63 MB more video memory at the first picture and 131 MB after playing once.
- Next: let go of the original's pictures when the proxy takes over, then measure a film that opens before its proxy is ready.
- Trap: `AHEAD` in `engine/src/media/windows.rs` is how far a reader decodes before it seeks. It is not a number of frames kept.

**https://github.com/HumanHarness/MOGA/issues/2403 The page server's memory.**

- State: open. `wgpu::MemoryHints::MemoryUsage` was measured in exports and preview: less memory, no measurable loss of speed. It is merged for every device the engine makes: https://github.com/HumanHarness/MOGA/pull/2473.
- Next: measure paused preview again.
- Trap: a second engine during export is intended and must stay.

**https://github.com/HumanHarness/MOGA/issues/2396 Background ffmpeg starves.**

- State: open. The first version is not on the remote. Commit `986be9bf1` is on the owner's Linux machine. In the full check all 3,943 tests passed, but the web build failed: `ops/log-store.ts` imports `throttled`, and the browser stand-in `web/src/ffmpeg.ts` does not have it. That is being fixed, then the branch is pushed again.
- What it does: background ffmpeg runs below normal priority with Windows' power throttling off, through one helper shared with the speech process.
- Measured on single commands: ffprobe median 32.57 s today, 0.38 s with that setting. The 4 s 720p encode went from 30.23 s to 1.30 s.
- Next: the Windows checks listed in the issue. None has been done on the new code.
- Trap: the effect only shows while the efficiency cores are busy.

**https://github.com/HumanHarness/MOGA/issues/2425 Playback stops for seconds.**

- State: open. Stacks from four stops show the window thread inside the graphics driver, and other processes stood still at the same time. The likely cause is that machine.
- Next: play the same film on another Windows machine with the probe. If it never stops there, close the issue.
- Trap: do not change security software or drivers on the test machine to find out.

**https://github.com/HumanHarness/MOGA/issues/2416 An Html page wider than its layer fails the export.**

- State: open. Nothing written in this line of work.

## https://github.com/HumanHarness/MOGA/pull/2349 Real-mouse acceptance

**State.** All 15 steps, two extra checks and the curve panel were run at `548594994` with the real mouse and 60 fps recordings. The head is now `0edda6787`. It fixes the vanishing curve panel and says so when a second drag is given up. Both passed in the real timeline interface without a window; nothing has been run at that head with a real mouse.

**What was found.** Eight problems have issues of their own. None was judged to block the PR:

- https://github.com/HumanHarness/MOGA/issues/2450: drags stay refused after a file is changed from outside. Not yet tried without this PR
- https://github.com/HumanHarness/MOGA/issues/2451: Esc during a drag does nothing. The trunk has no Esc handling either
- https://github.com/HumanHarness/MOGA/issues/2457: a second drag right after a release is lost
- https://github.com/HumanHarness/MOGA/issues/2458: a value typed during a refresh is lost
- https://github.com/HumanHarness/MOGA/issues/2459: a clip flashes after its left edge is trimmed by the lower half
- https://github.com/HumanHarness/MOGA/issues/2460: keyframe rows close and the selection is lost after a move to another track
- https://github.com/HumanHarness/MOGA/issues/2461: a lower-half drop into free space is refused with a misleading reason
- https://github.com/HumanHarness/MOGA/issues/2427: a `<Group>` without `start` is moved too far, so it jumps on release (it was already open)

Four findings have no issue yet. **None was compared with the trunk**, so whether this PR causes them is unknown:

- **Numbers stand still while dragging in the preview (step 11).** Text and shapes follow the mouse, but the X and Y fields in the parameters panel and the timeline's value rows keep the old number for the whole hold. They change only after the edit is saved. Seen in 3 of 3 runs.
- **The keyframe mark on a clip cannot be clicked.** With the clip halves on, pointing at the lower half covers the mark, so a click only selects the clip. Both clicks tried failed. The arrow in the track's header still opens the rows.
- **A `<Group>` without `start` jumps on release.** In a layer composition, the first child's start is added to the group's new start. A group dropped 1.47 s later was saved at 3.47 s. The server's `move_elements` alone does the same and this PR does not change that code; https://github.com/HumanHarness/MOGA/issues/2427 looks like the same problem.
- **The selection toolbar stays behind.** After a clip is moved to another track, its toolbar stays at the old place. It also stays over the panel when the timeline tab is switched to the graph.

**What is left, on real Windows.** At the new head: the curve panel, an insert, and a move to another track, once each, and the notice after a second drag that is given up. The owner decides whether this happens before or after the merge.

**How to rerun those three.** The test machine still has the changed NSH, the project and the mouse scripts, with a README beside them. In short: check out the new head, open the test project, then

- **Curve panel:** open the title's rows, pick a keyframe, press the curve button. Drag the card by its upper half over the second half of the title. The panel must stay. At `548594994` it vanished within 0.2 s.
- **Insert:** drag the badge by its lower half to the start of clip b. Clip b and its keyframes must move together, and a value changed afterwards must be written at the right time. This passed at `548594994`.
- **Another track:** pick clip b with its rows open and drag it to the free space on the track above. At `548594994` the rows closed and the selection was lost (https://github.com/HumanHarness/MOGA/issues/2460).

**How to drive it with the real mouse.** NSH drops the user's mouse in test windows. Build a separate copy of the pinned NSH and remove the two early returns that test `surface.testing() || agent_holds(msg)` in `nsh-platform-windows/src/window.rs`. Send input with `SendInput` and record with ffmpeg's `ddagrab`. Between runs, undo instead of rewriting the file: a write from outside makes the next drag be refused.

## https://github.com/HumanHarness/MOGA/pull/2415 Particle limits

**State.** Merged as `39e49419d`. The over-limit check and the timing of the four films are in comments on the PR (timing: https://github.com/HumanHarness/MOGA/pull/2415#issuecomment-7964826965). At `b4fab6401`, `one` draws 100,000 particles in 51 ms. `two`, `text` and `blur` pass 1.5 s a frame at 20,000–23,000, because each particle costs two render passes. Behaviour at the driver's 2 s limit was not tested on purpose; do not change that limit.

## Branches

| Branch                                | What it holds                   | State     |
| ------------------------------------- | ------------------------------- | --------- |
| `fix/export-end-2336`                 | Parts A and D of the export fix | See above |
| `fix/background-ffmpeg-priority-2396` | Background ffmpeg priority      | See above |

The measuring scripts hold paths of one machine, so they were not pushed. The probe is above, and the comparison can be rebuilt from its steps.
