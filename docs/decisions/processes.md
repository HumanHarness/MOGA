# Processes, threads and what is shared

Status: **the map of today is a survey** of `feature/wgpu` at `621b8a58f`, read and not measured; **the direction
is proposed**, and the parts a person settled on 2026-12-22 are marked "settled". It builds nothing. It is the one
page to read before adding a process, a thread, a cache or anything kept per project; the reasons and the checks
are in the documents it points to:

- [resources.md](./resources.md): the priority classes and the accounts that exist.
- [frame-supply.md](./frame-supply.md): the accounts as designed, the broker, the disk total, video memory, the
  windows of several open projects, a frame from asking to showing.
- [shared-serve.md](./shared-serve.md): one `moga serve` for a device, `moga mcp` forwarding to it, a file changed
  without MOGA, the tray.
- [frame-supply-audit.md](./frame-supply-audit.md): what is wrong today, F1–F24.

## 1. The rules

<a id="rules"></a>

New work follows these. Where today's code does not, the table in [§6](#gaps) says so and which step closes it.

1. **One serve for a device.** However MOGA was started (the npm command, the desktop app, an agent's
   `moga mcp`), everything on the device uses one `moga serve`: it is found, and started only when there is none.
   It is nobody's child. Settled; [shared-serve.md](./shared-serve.md#life).
2. **A connection for each agent, no state behind it.** `moga mcp` stays the command an agent starts, one process
   for each connection, and only forwards. A project's state (its files as read, its history, its renderer, who
   changed what) is in the serve, once. Settled; [shared-serve.md](./shared-serve.md#sessions).
3. **A process of its own for work that ends, may crash, or is not ours.** An export is a new process for each
   job, which the system cleans up whole when it ends. Pages (CEF), ffmpeg, a headless browser and speech are
   processes of their own for the same reasons. Settled.
4. **Threads inside one process where large data is handed on and a person waits.** Decoding, the frame cache and
   drawing share memory, so a frame is not copied between them: they are threads of the process that draws.
   Settled.
5. **Several projects open are windows of one app process**, with one device, one decode pool and one ledger.
   What a window's preview may hold follows the window's state, not a share for each project. Settled;
   [frame-supply.md](./frame-supply.md#windows).
6. **An export and the preview share no memory.** Each draws every frame itself on its own device. The one thing
   both read is the kept frames of pages on disk, which are a picture sequence. Settled;
   [frame-supply.md](./frame-supply.md#frames) §3.4, D6.
7. **One memory budget for the device, lent by class.** Every process that holds memory asks for it and says its
   class (`now`, `ahead`, `asked`, `later`, `upkeep`); a lower class gives back when a higher one asks; what a
   process held comes back when it ends. No process sizes itself from the whole machine, and none works unsaid.
   Settled (D1: the broker, a thread of the shared serve); [frame-supply.md](./frame-supply.md#broker).
8. **One disk total for the device**, in one cache folder a person may place, entries named by content, the least
   recently used going first. No figure for each project. Settled (D5, D5a);
   [frame-supply.md](./frame-supply.md#disk-total).
9. **The interface can go and the work stays.** A window closed, or the app in the tray, gives back everything it
   held; the serve, an export and an agent's work go on. Settled;
   [shared-serve.md](./shared-serve.md#tray).
10. **Nothing long on a thread a person or another agent waits on**: not the drawing thread, not the serve's one
    serving thread. [frame-supply-audit.md](./frame-supply-audit.md) F17; [shared-serve.md](./shared-serve.md#beside).
11. **A new process, thread, pool, cache or budget says where it takes from**, as the design lint already asks
    (`// sched: <class> via <account>`, `scripts/sched-lint.ts`), and is added to the tables of this page in the
    same change.
12. **No browser is kept running to draw.** MOGA's engine draws compositions and CEF draws their pages. The
    headless browser of the first render pipeline (`ops/render.ts`, Playwright) is on its way out: it is started
    only by what still needs it, never with a project, and by 1.0 nothing in a TSX project starts it. Settled
    2026-12-22; [§5a](#browser).

## 2. The processes

<a id="map"></a>

As designed. Blue is once for the device or the app, green once for each open project, orange once for each job,
purple once for each agent connection.

```mermaid
flowchart TB
  classDef device fill:#cfe2ff,stroke:#1d4ed8,color:#0b1f4d
  classDef project fill:#d1f2d9,stroke:#15803d,color:#0b3d1c
  classDef job fill:#ffe1c2,stroke:#c2410c,color:#4a1d04
  classDef conn fill:#ead7ff,stroke:#7e22ce,color:#2e0b52
  classDef disk fill:#eeeeee,stroke:#555555,color:#111111

  AG[an agent] -- stdio --> MCP["moga mcp<br/>forwards"]:::conn

  subgraph APP["the desktop app: one process"]
    WIN["a window for each project<br/>its preview (native stage)"]:::project
    DEV["one device, one decode pool, one ledger"]:::device
    WIN --> DEV
  end
  class APP device

  subgraph SERVE["moga serve: one for the device"]
    SES["a session for each connection"]:::conn
    CTX["a state for each open project<br/>files, history, renderer, watch"]:::project
    THR["the serving thread; worker threads"]:::device
    BROKER["the broker, a thread of its own<br/>lends the device's memory"]:::device
    SES --> CTX
  end
  class SERVE device

  MCP -- "a channel only the user can open" --> SERVE
  APP -- HTTP --> SERVE
  CTX --> PAGES["page server (CEF)"]:::project
  CTX --> STILL["engine for stills"]:::project
  CTX --> EXP["an export: moga-gpu<br/>its own device"]:::job
  EXP --> FF["ffmpeg"]:::job
  SERVE --> SPEECH["speech"]:::device

  APP -. asks .-> BROKER
  CTX -. asks .-> BROKER
  EXP -. asks .-> BROKER

  CACHE[("one cache folder for the device")]:::disk
  PROJ[("a project's folder")]:::disk
  APP --> CACHE
  EXP --> CACHE
  PAGES --> CACHE
  CTX --> PROJ
```

Each process, as it is today and as designed:

| Process                                                               | Today: started by, and how many                                                                                                                                      | As designed                                                                                                                | A device of its own                       | Why a process                                                                                                               |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| The desktop app (an NSH shell with `studio/ext/moga-native`)          | a person; one, with a window for each project (`studio/windows.ts:1-5`)                                                                                              | the same; may stay in the tray with no window                                                                              | yes, one for all windows (`stage.rs:1-3`) | it is the interface; the preview is in it so that a decoded frame is not copied                                             |
| `moga serve` (Node)                                                   | the app (`studio/features/engine.ts:155-192`) or a person; one for each app or command, leaves 2 s after the app (`cli/moga.ts:141-153`); two cannot find each other | **one for a MOGA home**, found by a lock and a file, nobody's child, leaves when idle                                      | no                                        | another runtime than the engine; needed with no window                                                                      |
| `moga mcp` (Node)                                                     | an agent, one for each connection (`mcp/server.ts:474-488`); **runs operations itself with a renderer of its own** (`mcp/server.ts:91-101`)                          | one for each connection, **forwards only**                                                                                 | no                                        | MCP over stdio is a child of the agent                                                                                      |
| MCP over HTTP                                                         | inside `moga serve`, a session for each project (`mcp/http.ts`)                                                                                                      | a session of the shared serve like any other                                                                               | no                                        | not a process                                                                                                               |
| An export, `moga-gpu` with an encoder                                 | `ops/engine-draw.ts:31-34`, a new process for each export; within one call, films one at a time (`:316`); **no limit on exports at once, and no memory asked for**   | the same process for each job; **asks the broker as `asked`** before it starts and waits when refused                      | yes (`engine/src/gpu.rs:4393-4395`)       | ends with the job; a crash or a driver fault does not reach the app                                                         |
| The engine kept for stills, `moga-gpu --serve`                        | `ops/engine-session.ts`, one for each project (`kept`, `:126`), let go 30 s after the last still (`:32`)                                                             | the same, in the shared serve only                                                                                         | yes                                       | a still for an agent needs no window                                                                                        |
| The page server, `moga-gpu --pages` with CEF, and CEF's own processes | `server/pages.ts:159`, one for each project, from the first page drawn                                                                                               | the same                                                                                                                   | not checked                               | a page is code from outside and may crash; Chromium is many processes by design                                             |
| A headless browser                                                    | `ops/render.ts:120-148`, one for each renderer, so one for each project and **one more for each `moga mcp`**                                                         | **retired** ([§5a](#browser)): not started by a TSX project; behind a setting, off by default, for a project still in JSON | —                                         | not ours                                                                                                                    |
| ffmpeg, ffprobe, `moga-denoise`                                       | one for each call (`ops/ffmpeg.ts`, `engine/src/encode/ffmpeg.rs`, `ops/denoise-job.ts`)                                                                             | the same                                                                                                                   | no                                        | not ours; ends with the call                                                                                                |
| Speech                                                                | one for each Node process, kept and used by all its projects (`ops/speech-job.ts:118`)                                                                               | one, in the shared serve                                                                                                   | no                                        | a model slow to load                                                                                                        |
| The broker                                                            | does not exist: a file for each process in `<home>/memory/`                                                                                                          | **not a process**: one for the device, a thread of the shared serve                                                        | no                                        | its own thread, so that a call holding the serving thread holds no ask; [why not a process](./frame-supply.md#broker-where) |

That all of the app's windows are one process is read from `studio/windows.ts` and the native extension, not from
NSH, whose inside is not in this repository. Giving each project's preview a process of its own was weighed and
**not chosen**: a device each, no shared decode pool or cache, and no way known to ask NSH for it; what it would
give, a crash kept to one project, is answered by each preview building itself again
([frame-supply.md](./frame-supply.md#windows)).

## 3. The threads

<a id="threads"></a>

| Process                                   | Thread                                                                                                                | For                                                          | How many             |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------- |
| `moga serve`, `moga mcp`                  | the serving thread                                                                                                    | every request, operation and MCP call                        | 1                    |
|                                           | PNG worker (`ops/png-work.ts:109`)                                                                                    | encoding and decoding PNG off the serving thread             | 1, ended when idle   |
|                                           | frame decode workers (`ops/frame-decode.ts:115-131`)                                                                  | reading kept frames                                          | cores − 1, at most 8 |
|                                           | speech workers (`ops/speech/process.ts:34`)                                                                           | speech                                                       | as speech needs      |
| `moga serve`, as designed                 | the broker ([frame-supply.md](./frame-supply.md#broker))                                                              | lending the device's memory                                  | 1                    |
| The engine: an export, and inside the app | the drawing thread (in the app, NSH's render thread, `stage.rs`)                                                      | draws; **waits on nothing** (rule 10)                        | 1                    |
|                                           | `moga-cpu-decode-{i}` (`media/cpu.rs:33-39`)                                                                          | software decoding, at a lowered priority                     | cores − 1            |
|                                           | `moga-decode`, `moga-decode-{k}` (`media/ahead.rs`)                                                                   | a clip's frames ahead of the playhead                        | for each clip        |
|                                           | `moga-open` (`media/mod.rs`)                                                                                          | opening a clip off the drawing thread                        | as needed            |
|                                           | `moga frame cache write`, `moga frame cache read` (`frame_cache/disk.rs:241-256`)                                     | the frame cache's disk tier                                  | 1 each               |
|                                           | `moga page frames` (`outside/cache.rs:90`)                                                                            | writing a page's kept frames                                 | 1                    |
|                                           | `moga-memory-device` (`memory/device.rs:158`)                                                                         | writing and reading the device's memory entries              | 1                    |
|                                           | `moga-decoder-busy`, `moga-cpu-busy`, `moga-mf-warm`, `moga-mf-times`                                                 | measuring decoder load; Media Foundation's warm-up and times | 1 each               |
| The app only                              | `moga-stage-load`, `moga-stage-ticker`, `moga-stage pages`, `moga-stage-sound`, `moga-stage-sound-read`, the camera's | loading a composition, the clock, pages, sound, the camera   | 1 each               |

The engine has no thread of its own for encoding: a picture goes to the system's encoder or to ffmpeg. It has no
async runtime.

The worker threads of `moga serve` belong to the process, not to a project: all open projects share them, which is
rule 7's reason for one account. A pool sized from the machine is right only where one process has it; the same
pool in every `moga mcp` is F2 of the audit, and goes with rule 2.

## 4. Shared, or one for each

<a id="shared"></a>

| What                          | One for the device or the app                                                    | One for each open project                                           | One for each job or connection                              |
| ----------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------- |
| The app                       | the process, the device, the decode pool, the ledger                             | a window, its preview, its place in the priority table              | —                                                           |
| The serve                     | the process, the serving thread, the worker threads, speech                      | its state: files as read, history, renderer, watch, conversations   | a session for each connection, with its own current project |
| MCP                           | —                                                                                | —                                                                   | a `moga mcp` for each agent connection                      |
| The engine                    | the code: one library, in the app and in `moga-gpu`                              | the page server, the engine kept for stills, the headless browser   | an export                                                   |
| Memory                        | the budget, lent by the broker                                                   | nothing fixed: a project holds what its window's state ranks        | what a job was lent, returned when it ends                  |
| Video memory                  | —                                                                                | —                                                                   | a figure for each process that owns a device                |
| Cores                         | the count kept for the interface, and the places for heavy work (`ops/cores.ts`) | —                                                                   | a job's share                                               |
| The hardware decoder          | 2 places in a process                                                            | the focused playing window has one                                  | an export's own                                             |
| Cache disk                    | the total and the folder                                                         | a list of the names a project used, so that it can be emptied alone | —                                                           |
| A project's files and history | —                                                                                | the project's folder                                                | —                                                           |

**The rule behind the table.** Shared: what costs to have twice and does no harm shared (a device, a pool of
threads, a model, a budget). One for each project: what holds that project's truth or runs its code (state, pages).
One for each job: what must end cleanly. A new part is put where its answer to those three questions puts it, and
a part that would be one for each project **and** large is asked first whether it can instead be shared and ranked
by class.

<a id="export-browser"></a>

**An export has a CEF of its own**, and does not draw with the page server's (decided 2026-12-25, #2403). It starts
CEF at the first page frame that is not kept on disk, so an export made again with nothing changed in its pages starts
none; the frames a native preview kept are not taken, as they were drawn to a preview's rules
([frames kept](./gpu-engine.md#html-frames-kept)). Drawing for both in one process was weighed and not taken:

- **It would save little.** Measured on Windows with a 60 s film of a video and an `<Html>` layer: while exporting, the
  page server and its CEF hold about 174 MB of private memory and 12 MB of video memory, of about 2485 and 1561 for
  all of MOGA. That is the most sharing could save, for as long as both are in use: the page server ends 30 s after its
  last ask. The export's own engine, with its device, its decoder and its encoder, stays either way.
- **It would make each wait for the other.** One thread drives CEF and draws one ask after another. An export waits up
  to 30 s for a page to reach its frame, and the preview promises an answer within its few milliseconds.
- **It would end them together.** A page that hangs has its page server ended after 60 s, and a crash there ends every
  page: today a preview starts another and the export goes on, or the export fails alone.
- **Exact frames would cross a pipe.** An export takes a page's picture straight into its texture, on macOS with no
  copy at all; from another process each 1080p frame is 8 MB to send.
- **An export also runs with no preview** (the command line, an agent, a cloud render), so its own way would stay.

## 5. Memory and disk

<a id="memory"></a>

**Memory.**

1. **One budget**: what a person set, or half the machine, less what the interface keeps.
2. **Asked for by class.** `now` the frame being shown; `ahead` what playing needs next; `asked` a job a person
   started (an export); `later` what was read or kept in case; `upkeep` sweeping.
3. **Given back in order**: `upkeep`, then `later`, yield when a higher class asks. A shown window's one frame is
   never taken.
4. **Inside the app** the ledger ranks its windows by their state with no message to anyone; **between
   processes** each asks the broker for its sum by class.
5. **A process that ends** returns what it held: its connection closes. One that cannot be told dead stays
   counted.
6. **An export asks before it starts.** Today it does not, and nothing limits how many run
   ([§6](#gaps)).

The states of a window, settled:

| The window                     | Shows    | Reads ahead             | Keeps                                         |
| ------------------------------ | -------- | ----------------------- | --------------------------------------------- |
| shown and playing              | `now`    | `ahead`                 | `later`                                       |
| shown, not playing             | `now`    | `later`                 | `later`                                       |
| covered by another             | as shown | as shown                | as shown: it is not a state of its own        |
| made smaller                   | as shown | as shown                | as shown, with fewer pixels decoded and drawn |
| minimised                      | —        | nothing; sound plays on | what it read, until someone needs it          |
| closed, or the app in the tray | —        | —                       | nothing: all given back                       |

Among shown windows the one with the focus comes first.

**Disk.**

1. **One total** for all of MOGA on the device, and one folder for kept frames, in the system's cache place unless
   a person chose another.
2. **Named by content**, so two projects that draw the same thing keep it once, and a project moved or copied
   finds its frames.
3. **Least recently used goes first**, never what was used in the last five minutes, and a floor of free disk is
   always left.
4. **A project's own files are not cache**: compositions, assets and history are the project's folder, travel
   with it and are never pruned.
5. **An export reads no kept whole frame**; it may read a page's kept frames.

## 5a. The headless browser goes

<a id="browser"></a>

Settled by a person on 2026-12-22. There are two browsers today because the engine came after the first pipeline:
CEF, inside `moga-gpu`, draws a composition's `<Html>` layers for the preview and for an export; a headless
Chromium started by Node (`Renderer.browser()`, `ops/render.ts:135`) is what drew everything before the engine
did. It is started the first time something asks, then **kept for as long as its renderer lives**, with pages kept
warm for a minute (`WARM_MS`), one for each project's renderer and one more for each `moga mcp`. One thing
still asks. A website is no longer taken as a reference (removed with its code in #2420, found to be of no use; what
older projects captured is still read, `ops/sites.ts`), and a component's page is drawn by CEF:

| What asks, or did                                               | Settled                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A target that is not a TSX composition: a project still in JSON | **kept behind a setting that is off by default**, built: `MOGA_JSON_STAGE=1` (`jsonDrawn`, `ops/chromium.ts`); without it the ask is refused and says how to convert. A project in JSON is converted when it is opened (`convertOnOpen`), so the setting is for MOGA's own tests and examples, and goes with them. Converting starts no browser |

What it saves: a browser that is not started holds nothing, so a TSX project has no Chromium process at all, and the
download of a Chromium (`ops/chromium.ts`) is not needed on a device that never turns the setting on.

So a TSX project never has a second browser: CEF is the one that draws pages, for the preview, for an export and
for a component's picture, and the headless Chromium is left to the setting for projects in JSON and goes with it
at 1.0. The other way round, Chromium alone and no CEF, was weighed and is not taken: a page's frames reach the
engine from CEF inside the engine's own process, and from the headless browser only as pictures encoded, passed
through Node and decoded, one trip for each frame, which a preview cannot keep up with.

**A component's page** (`still` and `look` of a component, a package's cover, `ops/registry/component-frames.ts`) is
an `<Html>` layer of a small composition written for it, so it is drawn as every such layer is: by CEF in the engine's
command line, with no path of its own. The frames of one picture come from one run (`moga-gpu --at`), which starts CEF
once; before, frames that were not evenly spaced took a run each, and so did every `look` at a film with a page. What
such a page draws is not kept in `out/baked/pages/`: it is made in `out/` for one picture and removed. Measured on
Linux with software drawing: 3 s after a component's still, 393 MB held by MOGA's child processes before, 171 MB
now; the still 1.8 s before and 1.5 s now, a cover in both themes 7.5 s and 5.6 s.

## 6. Where today differs

<a id="gaps"></a>

| Rule | Today                                                                                                                        | Closed by                                                          |
| ---- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 1    | a serve for each app or command, none findable; it ends with the app                                                         | [shared-serve.md](./shared-serve.md#steps) step 3                  |
| 2    | each `moga mcp` runs operations itself, with its own renderer, browser, worker threads and speech                            | shared-serve.md steps 4 and 5                                      |
| 5    | every preview asks the ledger as if alone; no rule for the focus or a minimised window                                       | [frame-supply.md](./frame-supply.md) step 5a                       |
| 7    | a file for each process, read by some and ignored by others; an export and the page server write no entry (F2, F3)           | frame-supply.md steps 4 and 4a                                     |
| 7    | exports are not limited and ask for no memory                                                                                | frame-supply.md step 4a                                            |
| 8    | caches in each project's `out/`, limits worked out for each project                                                          | frame-supply.md step 6                                             |
| 9    | no tray mode; closing the app ends the serve and every export under it                                                       | shared-serve.md step 6a, after step 3                              |
| 10   | the drawing thread waits in places (F17); two `spawnSync` calls hold the serving thread (`ops/engine-render.ts:109`, `:118`) | frame-supply.md step 5; shared-serve.md step 6                     |
| 12   | with the setting on, a headless Chromium for each renderer, kept once started                                                | the examples and the tests moved to TSX, then the pipeline deleted |

## 7. What is not known

<a id="unknown"></a>

- Whether NSH runs every window in one process, and whether it can tell an app that a window is fully covered: its
  inside is not in this repository. Rule 5 does not depend on the second.
- The "why a process" column is read from how the code is built; no earlier document records those choices.
- No figure on this page was measured. The measurements still to take are listed where each rule is designed.
