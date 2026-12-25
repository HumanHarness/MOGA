---
name: verify-stage-hello
description: Model-check that the Studio's preview always gets its stage page running and drawn, and that library covers never start while it loads. Use when a change touches studio/features/stage-page.ts (stageHtml, fetchStageHtml, remountStage), studio/features/preview-stage.ts (fetchStage, attachStage, releaseStage, detachStage, the watchdog, helloWait, owed, retry, onMessage hello/loaded, load), StageView in studio/features/stage-view.tsx, studio/background.ts (later, work, look, holdWhile), or studio/features/library-cover.tsx, or when the preview stays on 预览加载中 with "stage page: fetched, never said hello".
---

# Verify the stage's hello

The preview shows a composition through a stage page in a web view (`runtime/stage.html`). That page says hello only once its frame has loaded: NSH's web view hands it the message port on the frame's load event. So one request of the frame that never finishes keeps the page silent, and the Studio has to start the page again (`retry`). A page can also stop after its hello: its process ends, or a load never finishes (a font or a picture that never arrives). Beside it, the background queue (`studio/background.ts`) draws library covers, each on a stage of its own.

**Properties:**
1. **EventuallyReady.** In the end, the preview, while it is on screen, shows what it is asked to show. This holds as long as a stage page does not stall or stop for good every time it is started. If it breaks, the preview sits on 预览加载中 forever, as on app.trymoga.app in Edge on Windows (the diagnosis reads `stage page: fetched, never said hello`).
2. **CoverWaits.** No cover starts while the preview is loading. If it breaks, opening a project loads the covers' stages alongside the composition's on a busy PC.
3. **CoversDrawn.** Every cover asked for is drawn in the end, including after the preview's web view went away mid-load.

`formal/stage/StageHello.tla` models the code. TLC checks every order of these steps:
- the HTML fetched;
- the web view coming and going (a text, a picture or a compare shown);
- a page starting, stalling before its hello, or stopping after it;
- hello and the load's answer;
- an edit (a new load);
- the watchdog (or, in the older configs, the hello timer) firing;
- covers starting and ending.

The same runner checks `formal/stage/StagePageKind.tla`: the web view ends on the page of the kind shown (the engine's for a TSX tab, the DOM stage's otherwise) when the pages' HTML answers in any order; `StaleKind.cfg` takes an answer for a kind no longer shown and waits for good.

The runner also checks `StageHtml.tla` at each mount. `WrongMount` exposes cached HTML under another address, `LateHtml` accepts the first A after A → B → A, and `RetryHtml` lets a restart microtask replace a newer response. Run `node --test test/stage-html.test.ts` for the Studio page effect, hello, retry and release paths with controlled responses and a fixed seed. It supplies the window and scheduling bindings and needs no web build.

The same runner checks `formal/stage/PreviewReload.tla` after the first paint. Selection, disclosure, hover, playhead and layout can update overlays or the viewport. The stage loads its document for a changed content input or recovery. The model bounds outstanding generations so TLC can explore replies arriving out of order and a layout change during a load. Four fault configurations restore a layout- or same-document tab-triggered load, accept an obsolete reply, or reapply a stale bake tier. Replay selection, disclosure, viewport resize and inline navigation in a running Studio with `URL=<origin> node formal/stage/replay-reload.mjs <composition> <inline-composition> <child>`. It checks the stage messages and document requests.

### Playback during a refresh

`formal/stage/PlayReports.tla` holds one report in flight on one view and composition. The play number comes from the command at emission (Rust `plays` or the page and worker’s `playId`). Pause, seek, replay, a loop and release can intervene before delivery. `LateTime` and `LateEnd` remove the check for one report kind each. The model assumes updated senders. The bridge tests below also exercise legacy reports with no number.

`formal/stage/PreviewPlayback.tla` starts at frame 56. It splits elapsed time since the last playhead sample at 1000/15 ms. A report of 57 before the next sample must survive a refresh or pause. A batched seek to 56, rewind, loop or end takes precedence. Run `node --test test/preview-playback.test.ts` for the Studio bridges, the Web engine page with a controlled engine, and seeded playback commands.

| Config | Expected |
| --- | --- |
| PreviewPlayback | HoldsFrame and IgnoresLate hold |
| SampledResume | HoldsFrame fails when loaded resumes at the sample (5fc552475) |
| EqualSeek | HoldsFrame fails when a seek to the sample counts as following |
| OldLoaded, ReleasedPort, InactiveReport | IgnoresLate fails for a superseded load, retired view, or report outside active playback |

Web engine loadGen drops superseded work and loaded echoes seq. Native coalesces waiting loads but a compile already started can answer. Its loader carries seq back to EngineView. Both can report time before a same-target refresh completes. The model collapses older pending loads into one obsolete reply. It checks late time and ended after pause, during a target change and from released views. Neither sender identifies individual plays in these messages. Once the same view is playing again, a queued report from an earlier play is indistinguishable. The model assumes current reports there. It covers Studio commands only. Display timing and the last image belong to the native renderer.

## Run

```
node formal/stage/check.mjs        # or: pnpm verify:stage
```

It needs `java`. It uses `TLA2TOOLS=<tla2tools.jar>` when set. Otherwise it downloads TLC 1.7.4 once to `~/.cache/moga-tla` (the same jar as `verify-opfs-mirror`) and checks the file's sha256. It runs in about 10 seconds. Each config should give the result listed in `EXPECT` in `check.mjs`. Each line prints `ok` or `DIFF`. The script exits 0 when every config gives its expected result, 1 when one differs, and 2 when TLC did not run. A broken temporal property prints as `temporal violated`.

| Config | Models | Expected |
| --- | --- | --- |
| `StageHello.cfg` | the code (see the rules below) | every property holds |
| `Before.cfg` | the code before #574 (44486bd) | `CoverWaits` broken |
| `PR574.cfg` | #574's first push: a hello timer armed only by the fetch, a 30 s ceiling | `EventuallyReady` broken |
| `Timers.cfg` | #574's second push (c3bdc25): a hello timer per page, a growing wait, nothing after the hello, `st().web` never cleared | `EventuallyReady` or `CoversDrawn` broken |
| `NoGrow.cfg` | the code, with the wait stopping at 30 s | `EventuallyReady` broken |
| `ResetAtHello.cfg` | the code, with the restart count reset at each hello | `EventuallyReady` broken |
| `NoHold.cfg` | the code, without `holdWhile` | `CoverWaits` broken |
| `NoRelease.cfg` | the code, with a web view that goes leaving `st().web` set | `CoversDrawn` broken |
| `NativeStage.cfg` | a desktop's stage, drawn in the Studio's own process | every property holds, and it is never started again |
| `NativeWatched.cfg` | the same stage, watched as a page is (before #2770) | `NeverCut` broken |

These are the rules the code keeps, each with the config that shows it is needed:
- **A watchdog, not a timer** (`Watch`; `PR574`, `Timers`). Every second, while the preview has a page (`st().web`), it checks whether the page owes an answer (`owed()`: its hello, or the answer to the newest load handed to it) and has said nothing for `helloWait`. If so, it starts the page again (`helloAt = 0`, `retry`), with no limit. Any message from the page counts as life, and silence is measured from the page's start, its last message or the last load sent, whichever is latest. A timer armed per fetch ran out on the start screen; a timer for the hello alone never caught a page that stopped after it.
- **A wait that keeps growing** (`Grow`, `NoGrow`). `helloWait` doubles from 8 s up to 2 min, and a load gets one step more (16 s to start). With a 30 s ceiling, a page that needed longer was cut every time.
- **The count resets only once the page draws** (`ResetAtHello`). `restarts` goes back to 0 at `loaded` (or at a hello when there is nothing to show). Reset at every hello, a load slower than the wait would be cut, start again, say hello, and be cut again forever.
- **A web view that goes is released** (`Release`, `NoRelease`). `StageView` (`studio/features/stage-view.tsx`) calls `releaseStage` on unmount, which clears `st().web`, `helloAt` and `ready` unless a newer web view has already attached. Otherwise the covers' hold kept waiting on a page that was gone.
- **A desktop's stage is not watched** (`Native`, `NativeWatched`). It is no page (`nativeStageShown`): it has nothing to fetch, no process of its own, and says hello at once. It answers a load only once its renderer is made, which can take a minute on a busy PC, and a restart would drop the renderer half made.
- **Covers hold while the preview loads** (`Hold`, `NoHold`). `holdWhile` in `preview-stage.ts` counts as busy any preview that has a web view and a target, is not ready, has not failed, and is not comparing.

## Replay on a real build

```
node formal/stage/replay.mjs                          # serves web/dist (pnpm web:build first)
URL=https://app.trymoga.app node formal/stage/replay.mjs
```

By default this replays the late-open path that `PR574` finds. It opens the tab and waits `WAIT` ms on the start screen (12 s by default). Then it opens a copy of the sample, holds back the preview frame's first `HOLD` stage scripts (1 by default), and waits up to 150 s for the preview to draw. It exits 0 when the preview drew and 1 when it never did. With `FONT=1` it replays `Timers` instead: the page says hello, but its first load waits on a font that never arrives. On 44486bd (deployed on 2026-12-06) both exit 1. It launches Chromium with `--disable-features=IsolateSandboxedIframes`, because otherwise Playwright does not see the sandboxed frame's requests and cannot hold them. `CHROMIUM=<path>` picks the browser. With `HOLD=3 WAIT=0` it replays the cap of two restarts in `Before`.

## Reading a result

- **`DIFF` on `StageHello`:** either the change broke a property, or the model no longer matches the code. TLC prints the shortest path. Read it with the pstack `/statechart` skill, and tell each step in the code's words.
- **`DIFF` that reads `pass` on any other config:** the model can no longer find that bug. Undo the model change.
- **Before you call a path a bug,** replay it on the real build, as `replay.mjs` does. If it does not reproduce, assume the model is wrong until you show otherwise. Fix the model, never the property.
- **When a change to the covered code is intended,** update the action it changes. Keep each action one step in the code, with the code reference in its comment.

## Coverage

| Model part | Code |
| --- | --- |
| `Fetch` | `preview-stage.ts` resets hello on address changes. `stage-page.ts` fetches the page and exposes only HTML for the current address. The accepted response starts the watchdog. |
| `Mount`, `Unmount`, `Release` | `StageView` (`studio/features/stage-view.tsx`) (`attachStage`, `releaseStage` on cleanup), `detachStage` and `phone-stage.tsx`; `view` is the web view in the page, `mounted` is `st().web` |
| `PageStarts`, `PageStalls`, `PageDies`, `Hello` | the frame's load (NSH hands over the port), `runtime/host.ts` `reply({ type: 'hello' })`, and `onMessage` hello (`load()`). Only a hello from the kind of page `stagePage` asks for counts (the engine's says `engine: true`), and `load()` sends nothing before it: `Answer` needs `hello` |
| `Answer`, `Edit`, `KeepFrame` | `onMessage` loaded for the newest `seq` (`restarts = 0`), and the effect on `revision()` that calls `reload()`: the same target already drawn loads again over its frame (`ready` stays, `refreshing`), anything else covers it (`send` sets `sentSeq`, `sentAt`) |
| `Watchdog`, `Owes`, `TooQuiet`, `Grow`, `ResetAtHello` | the watchdog effect (`WATCH_MS`, `HELLO_MS`, `helloWait`, `owed`, `heardAt`), `retry()` |
| `TimerFires`, `Cap`, `ArmOnMount` | the hello timer the watchdog replaced (older configs only) |
| `ChoreStart`, `ChoreEnd`, `Hold` | `background.ts` `work`, `look`, `busy`, `holdWhile`; `library-cover.tsx` `later({ run: ask })` |

Assumed and not modeled:
- **Time.** `Grow` stands for "the wait ends up longer than any page that does start takes". The model calls a page slow or stalled, never "39 s".
- **A page that dies after its hello.** The Studio then waits on `slow` and the retry button.
- **Playing and scrubbing,** which make the queue wait too, and the 2 s of quiet that `look` asks for.
- **The release of a web view** is reproduced in a browser by hand (hold the stage script, open a layer's source, open Library); replay.mjs does not script it.
- **A cover already running when a load starts.** It finishes, because `ask` takes no signal. `CoverWaits` covers only the start of a cover.
- **Failed loads** (`trace.error`), **compare tabs,** and **several windows.** Each window keeps its own stage state.

Sync commit: the commit that last changed this line (`git log -1 --format=%H -S"Sync commit" -- .agents/skills/verify-stage-hello/SKILL.md`). The model describes the code above at that commit. Move this commit forward only after you have confirmed that the model still describes the code at the new commit.
