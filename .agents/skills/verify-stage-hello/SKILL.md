---
name: verify-stage-hello
description: Model-check that the Studio's preview always gets its stage page running and drawn, and that library covers never start while it loads. Use when a change touches studio/features/preview-stage.ts (stageHtml fetch, attachStage, detachStage, the hello timer, helloWait, retry, onMessage hello/loaded, load), studio/background.ts (later, work, look, holdWhile), or studio/features/library-cover.tsx, or when the preview stays on 预览加载中 with "stage page: fetched, never said hello".
---

# Verify the stage's hello

The preview shows a composition through a stage page in a web view (`runtime/stage.html`). That page says hello only once its frame has loaded: NSH's web view hands it the message port on the frame's load event. So one request of the frame that never finishes keeps the page silent, and the Studio has to start the page again (`retry`). Beside it, the background queue (`studio/background.ts`) draws library covers, each on a stage of its own.

**Properties:**
1. **EventuallyReady.** In the end, the preview shows what it is asked to show. This holds as long as a stage page does not stall for good every time it is started. If it breaks, the preview sits on 预览加载中 forever, as on app.trymoga.app in Edge on Windows (the diagnosis reads `stage page: fetched, never said hello`).
2. **CoverWaits.** No cover starts while the preview is loading. If it breaks, opening a project loads the covers' stages alongside the composition's on a busy PC.
3. **CoversDrawn.** Every cover asked for is drawn in the end.

`formal/stage/StageHello.tla` models the code. TLC checks every order of these steps:
- the HTML fetched;
- the web view coming and going (a text, a picture or a compare shown);
- a page starting or stalling;
- hello and the load's answer;
- an edit (a new load);
- the hello timer firing;
- covers starting and ending.

## Run

```
node formal/stage/check.mjs        # or: pnpm verify:stage
```

It needs `java`. It uses `TLA2TOOLS=<tla2tools.jar>` when set. Otherwise it downloads TLC 1.7.4 once to `~/.cache/moga-tla` (the same jar as `verify-opfs-mirror`) and checks the file's sha256. It runs in about 10 seconds. Each config should give the result listed in `EXPECT` in `check.mjs`. Each line prints `ok` or `DIFF`. The script exits 0 when every config gives its expected result, 1 when one differs, and 2 when TLC did not run. A broken temporal property prints as `temporal violated`.

| Config | Models | Expected |
| --- | --- | --- |
| `StageHello.cfg` | the code (see the rules below) | every property holds |
| `Before.cfg` | the code before #574 (44486bd) | `CoverWaits` broken |
| `PR574.cfg` | #574's first push: the timer armed only by the fetch, a 30 s ceiling | `EventuallyReady` broken |
| `Cap.cfg` | the code with the old cap of two restarts | `EventuallyReady` broken |
| `NoArm.cfg` | the code, without a timer for each new web view | `EventuallyReady` broken |
| `NoGrow.cfg` | the code, with the wait stopping at 30 s | `EventuallyReady` broken |
| `NoHold.cfg` | the code, without `holdWhile` | `CoverWaits` broken |

These are the rules the code keeps, each with the config that shows it is needed:
- **Restart without a limit** (`Cap`). A silent page is started again for as long as it stays silent.
- **One timer per page** (`ArmOnMount`, `NoArm`). The hello effect reads `pages`, which `attachStage` raises, so every new web view arms its own timer. A timer armed only by the fetch ran out on the start screen.
- **A wait that keeps growing** (`Grow`, `NoGrow`). `helloWait` doubles from 8 s up to 2 min. With a 30 s ceiling, a page that needed longer than that was cut every time.
- **Covers hold while the preview loads** (`Hold`, `NoHold`). `holdWhile` in `preview-stage.ts` counts as busy any preview that has a web view and a target, is not ready, has not failed, and is not comparing.

## Replay on a real build

```
node formal/stage/replay.mjs                          # serves web/dist (pnpm web:build first)
URL=https://app.trymoga.app node formal/stage/replay.mjs
```

This replays the late-open path that `PR574` and `NoArm` find. It opens the tab and waits `WAIT` ms on the start screen (12 s by default). Then it opens a copy of the sample, holds back the preview frame's first `HOLD` stage scripts (1 by default), and waits up to 150 s for the stage to run. It exits 0 when the stage ran and 1 when it never did. On 44486bd (deployed on 2026-12-06) it exits 1. It launches Chromium with `--disable-features=IsolateSandboxedIframes`, because otherwise Playwright does not see the sandboxed frame's requests and cannot hold them. `CHROMIUM=<path>` picks the browser. With `HOLD=3 WAIT=0` it replays `Cap` instead.

## Reading a result

- **`DIFF` on `StageHello`:** either the change broke a property, or the model no longer matches the code. TLC prints the shortest path. Read it with the pstack `/statechart` skill, and tell each step in the code's words.
- **`DIFF` that reads `pass` on any other config:** the model can no longer find that bug. Undo the model change.
- **Before you call a path a bug,** replay it on the real build, as `replay.mjs` does. If it does not reproduce, assume the model is wrong until you show otherwise. Fix the model, never the property.
- **When a change to the covered code is intended,** update the action it changes. Keep each action one step in the code, with the code reference in its comment.

## Coverage

| Model part | Code |
| --- | --- |
| `Fetch` | `preview-stage.ts`: the effect that fetches `${base}/runtime/stage.html` and sets `stageHtml` |
| `Mount`, `Unmount` | `attachStage` (raises `pages`), `detachStage`, and the web view mounted again in `preview.tsx` and `phone-stage.tsx` |
| `PageStarts`, `PageStalls`, `Hello` | the frame's load (NSH hands over the port), `runtime/host.ts` `reply({ type: 'hello' })`, and `onMessage` hello (`restarts = 0`, `load()`) |
| `Answer`, `Edit` | `onMessage` loaded for the newest `seq`, and the effect on `revision()` that calls `load()` |
| `TimerFires`, `Cap`, `Grow`, `ArmOnMount` | the hello effect (`HELLO_MS`, `helloWait`, `pages`), `retry()` |
| `ChoreStart`, `ChoreEnd`, `Hold` | `background.ts` `work`, `look`, `busy`, `holdWhile`; `library-cover.tsx` `later({ run: ask })` |

Assumed and not modeled:
- **Time.** `Grow` stands for "the wait ends up longer than any page that does start takes". The model calls a page slow or stalled, never "39 s".
- **A page that dies after its hello.** The Studio then waits on `slow` and the retry button.
- **Playing and scrubbing,** which make the queue wait too, and the 2 s of quiet that `look` asks for.
- **A cover already running when a load starts.** It finishes, because `ask` takes no signal. `CoverWaits` covers only the start of a cover.
- **Failed loads** (`trace.error`), **compare tabs,** and **several windows.** Each window keeps its own stage state.

Sync commit: the commit that last changed this line (`git log -1 --format=%H -S"Sync commit" -- .agents/skills/verify-stage-hello/SKILL.md`). The model describes the code above at that commit. Move this commit forward only after you have confirmed that the model still describes the code at the new commit.
