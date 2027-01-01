# Frame supply and resources: the audit

Date: 2026-12-22 · Status: findings, for the design in [frame-supply.md](frame-supply.md) · Read at `f145a7b79`
(`feature/wgpu`); the two pull requests it leans on, #2386 (head `16688d065`) and #2358 (head `4b0bfabb3`), are drafts and
not merged, and are read as text only

What this is: every place where memory, video memory, cores, the hardware decoder, disk and browser storage are
lent, and every step a frame takes from decode to the screen, the caches and an export, read for whether the whole
holds together. Parent: #2100. Nothing in the product was changed.

## Verdict

**Partly sound.** The principles are right and each mechanism holds on its own: one set of priority classes, an
account per resource, a lint that refuses a budget outside an account, memory charged by an object that gives back
when dropped, frames named by what their pixels depend on, files published by write-then-move, an export that draws
its own frames. These stay.

What does not hold is **between** mechanisms and **between** processes, where no single rule is kept:

1. **"This frame is whole" is decided in four places with four rules**, and two of them are wrong on the web stage.
2. **A page's answer does not say what it answers**, so a late one can be shown and held as current.
3. **The device's memory account is kept by some processes and ignored by others**, and the two readers of it
   (Node and Rust) count differently.
4. **Nothing acts on pressure unless a frame is being drawn**, and several large holdings are in no account at all.
5. **The disk has budgets per cache and per project but no total**, two implementations of pruning, and on the web
   a person's media is given up before a cache is.

No restructuring of the engine is needed. What is needed is one rule per boundary, kept in one place: the design
gives them.

## How to read a finding

- **Severity**: P0 a wrong picture shown or kept, or an account lent past its size; P1 work lost, stuck or unbounded;
  P2 slower or less fair than designed; P3 a document or tool that misleads.
- **Evidence**: `direct` I read the lines named; `survey` a reading pass over the source reported them and I did
  not open every line myself; `ran` reproduced by running; `suspected` follows from the source but no line proves
  it. **Nothing in the product was run here**: no finding below is reproduced by this audit except F20 and F22.
  `reported` marks what another thread reproduced: **F3 and F4 were reproduced on a Mac in a controlled setting**;
  whether a person's real browser storage has been filled with wrong frames by them is not shown.
- **Model**: the negative control in `formal/frame-supply` that shows what the missing rule lets through. It shows
  the consequence in the model, not in the product.

## P0

### F1. A frame with a page in it is never kept, and never filled in while resting (native)

- Evidence (direct): `studio/ext/moga-native/src/stage.rs:1829-1835` and `:1961-1972` skip any frame whose
  `prims.outside` is not empty; `pages.rs:137-175` asks one frame ahead while playing and nothing in the background;
  the native stage never sends `"bake": true`.
- Trigger: any composition with an `<Html>` element.
- Impact: such frames are drawn again at every visit; the cache bar never fills for them; playback of a heavy page
  cannot get ahead. This is #2385.
- Recommendation: keep a frame when every page in it answered for exactly this generation and frame (F2 first, or
  what is kept is wrong), pages being kept by default under [the rule for pages](frame-supply.md#pages); fill ahead in class `ahead`, behind in `later`. PR #2386 keeps the exclusion; it is the
  next step after it, not part of it.

### F2. A page's answer carries no generation and no request

- Evidence (direct): `pages.rs:100-131` hands an answer over by its key alone; `engine/src/outside/handed.rs:276-323`
  calls it fresh when `held.frame == frame`.
- Trigger: edit, tune or switch a tab so that the same page is asked again for the same frame number while an older
  answer is on its way.
- Impact: the older picture is taken as current, and while paused it stays (nothing asks again).
- Model: `UntaggedPage` → `ShownHonest` violated (72 states). Monkey: `tagged` off, found as `tick, tune`.
- Recommendation: every ask carries (generation, page identity, frame) and the answer repeats it; one for something
  else is dropped **and wakes the view** (`DroppedQuietly` shows why the wake is part of the rule).

### F3. On the web stage with no server, a write is forwarded as a read

- Evidence (survey, marked verified by the pass; reported as reproduced on a Mac): `runtime/engine-stage.ts:131-137` keeps only the range header;
  `runtime/app-fetch.ts:25` carries no method or body; `studio/features/stage-asks.ts:37` does a GET;
  `web/src/serve-baked.ts` answers 404, or 200 with the old bytes.
- Trigger: the web trial (no server), any bake.
- Impact: a whole-frame bake never stores anything; where a file of that name exists, the 200 counts as stored.
  Page bakes still mark frames kept (`runtime/engine-serve.ts:182-184`, `runtime/engine-page-frames.ts:80`).
- Model: `AnyAnswer` → `AckIsReal` violated (4,449 states). Monkey: `receipt` off.
- Recommendation: carry method and body through the relay; count a write only on an answer that names the bytes it
  took (length and check), never on a status alone.

### F4. A frame with a page still owed can become a kept whole frame (web)

- Evidence (survey, marked verified; reported as reproduced on a Mac): `exactly()` returns with pages still owed (`runtime/engine-serve.ts:286-298`);
  the baker checks bytes, width and generation only (`runtime/engine-bake.ts:110`); the key cannot tell.
- Trigger: a page slower than `exactly()` waits.
- Impact: a frame missing its page is stored under the key of the whole one and shown from then on.
- Model: `PartKept` → `CacheSound` violated (3 states). Monkey: `whole` off, found by the first draw.
- Recommendation: "exact" is worked out once, where the frame is drawn, and travels with it; no cache admits a
  frame that does not carry it.

### F5. The device's memory account is not one account

- **Closed** (PR #2358, then #2102): `moga-gpu` draws under `--memory-budget`, both readers count alike, an engine's
  claims go as it ends, the Rust reader removes a dead process's report and claims as Node does, and `moga-play` says what
  it holds. The page server draws under `--memory-budget` as well and counts the pictures it holds. Not counted: what
  Chromium's own processes take. A number the system uses again stays counted until that process ends: with the
  [broker](frame-supply.md#broker) a holder is gone when its connection is, so the files get no start time of their own.
- Evidence: `engine/src/memory/device.rs:76-113,183-224` (direct) subtracts every other process's whole `mib`,
  while `ops/memory-ledger.ts` `countedMiB` (direct) takes `mib − later` and counts a window only past `UI_GIB`;
  `moga-gpu` (export, `--pages`, `--serve`) and `moga-play` never call `device::account` and run on a default of
  1 GiB each (survey); the page server has no entry (survey); the native process's entry is never removed on exit
  (survey); the Node reader removes a dead process's entry (`ops/memory-ledger.ts:56-57`, direct) but the Rust
  reader removes nothing, and on Windows its `alive()` answers true for every failure of `OpenProcess`
  (`device.rs:104-107`, direct), a process that is gone included, so **while no Node process is reading** a dead
  entry counts for `STALE_MS`, six hours; no entry says when its process started, so a number the system uses
  again is taken for the old process; `ops/memory-lease.ts:105-107` (direct) grants the first page when nothing is left and
  does not count it; `ops/proxy-jobs.ts:151` (direct) runs an asked job that got no memory with a release that
  does nothing.
- Trigger: an export beside a preview, two windows, or a crash.
- Impact: the sum held can pass the budget with nobody having broken a rule of its own; after a crash, with only
  windows left running, the rest run short for hours.
- Model: `ReadThenTake` → `NoOverLend` (32 states), `UnsaidFirst` → `Told` (3), `NoSweep` → liveness (1,249).
  Monkey: `said` and `sweep` off.
- Recommendation: this is #2102 and PR #2358 (claims that cannot be changed, one emergency page per account,
  `--memory-budget` for `moga-gpu`). What #2358 leaves: one counting rule for both readers, the page server and
  `moga-play` as members, removal on exit, and a reader that goes by what the system answers: no such process is gone and is dropped, not
  allowed is alive, and "cannot tell" stays counted while fresh (leaving a live process out lends twice); the
  process's start time in the entry against a reused number ([the table](frame-supply.md#account)).

## P1

### F6. A bake is kept without checking the document did not change under it (web)

- Evidence (survey): no generation check after the write or after the "already baked" read
  (`runtime/engine-bake.ts:103-104,114-116`); `show()` draws after pause, seek or load with no check (`:145-149`).
- Model: `KeyAtEnd` → `CacheSound` (195 states). Monkey: `keyAtStart` off, `bake, replace, baked`.
- Recommendation: the key is taken when the bake starts and the result is kept under that key or not at all.

### F7. An ask for a page can wait for ever, and one failure stops asking

- **Closed**: a page process that does not answer within a minute is ended and the next ask starts another
  (`server/pages.ts`); the native preview asks a failed server again after a wait that doubles, a minute at most, and
  is woken for it at rest; a load asks at once; a download is not one of a still frame's tries.
- Evidence (direct): `pages.rs:206-208`, no time limit and `limit(u64::MAX)`; (survey) one transport error sets
  `failed` until the next compiled load, and an unchanged reload does not reset it.
- Impact: `busy` stays set; the frame is never whole; with F1 fixed, the fill stops there.
- Model: the liveness `Settles`; `DroppedQuietly` is the same shape.
- Recommendation: a time limit per ask, counted retries with a growing wait, and reset on any load.

### F8. Pressure is acted on only while drawing

- Evidence (survey): the native stage sheds inside `render`; `engine/src/frame_cache/pressure.rs` is a test, and the
  engine listens to no signal from the system; the layer cache's `give_way` runs inside a paint.
- Trigger: a paused window when another process starts an export.
- Impact: what is held for later stays held exactly when it should be given back.
- Model: `NoGiveBack` → liveness (14,030 states). Monkey: `giveBack` off.
- Recommendation: a tick while idle that reads the account and sheds; the system's own low-memory signal where
  there is one ([platforms](frame-supply.md#platforms)).

### F9. Large holdings in no account

- **Closed in part**: the page frames an engine was handed (`Handed.held`) are charged as `now`; the frames on their way to
  disk are since PR #2386. On the GPU, the renderer's own textures and spares and
  the decoder's pool are in the system's figure for the process, and the kept frames make room for them
  (`engine/src/memory/video.rs`, #2104). An export's decoded picture files are counted, and those off the screen go
  when room is short, those on it their pixels (`engine/src/media/pictures.rs`, #3026); on the GPU it keeps a picture
  only at the sizes it is drawn at (`Renderer::reduced`). A preview's are counted and go alike, after the frame
  cache's frames, and are read ahead on threads (`Media::read_picture`). An export closes a clip once none of the
  frames it reads ahead shows it (`Media::close_passed`), its decoder with it. Open: the decoder's pool in the memory account, the page process.
- Evidence (survey): a page's held picture (`Handed.held`), the queue of frames read back for writing (a channel
  with no bound), three write buffers on their way, the decoder's pool of 16 buffers (`Pool::KEEP`), the staging
  ring, the renderer's own textures and spare, and the whole page process. In the engine `Now`, `Asked` and
  `Upkeep` are never charged; `engine/src/media/ahead.rs:676-690` (direct) charges the first frame whether or not
  it fits.
- Impact: the ledger's "used" is below what is held; `Used <= Budget` cannot be claimed (PR #2358 says as much: "a
  bound on cooperating grants, not a bound on RSS").
- Recommendation: charge each, or state its fixed bound in the budget's reserve; bound the queue.

### F10. Video memory has no account

- Evidence (survey): only the Windows hardware decoder asks the adapter (`windows.rs:841`); libav and NVDEC never
  call `fits`; macOS has no places logic; the native stage, an export and the page process each open a device and
  none knows of the others. #2104 is undecided.
- **Closed in part** (#2104): what the preview keeps on the GPU for later stays under the system's figure for the
  process, and a texture the device refuses is heeded (`engine/src/memory/video.rs`); a clip on NVDEC asks NVML first
  (`engine/src/media/nvml.rs`). A Mac opened 64 decoders and turned none away, so nothing is asked there.
- Recommendation: [decision D2](frame-supply.md#decisions).

### F11. The disk has no total and two pruners

- **Closed in part** (#2380): every project's caches on a volume keep to one total and leave its floor free
  ([resources](resources.md#disk-device)). Open: one folder for all of them, and the engine's own pruning of a folder.
- Evidence: `ops/disk-budget.ts` (direct) keeps `noteHeld` in a map per process; nothing spans projects (#2380);
  (survey) pruning exists in Rust and in Node; `*.part` files are unseen by the engine's; `pruneBakedFrames`
  protects nothing in use (it read every file's size on every write until #3244); reads on the web never touch a file's time, so the
  oldest **written** goes, not the least **used**; the page cache's budget is fixed from the command line at
  start; `Disk.asked` and `Cached.files` grow without bound.
- Recommendation: one pruner (`ops/cache-store.ts` `sweepFolder`, which already spares what was used in the last
  five minutes), one total for the device, and the engine asks it instead of pruning.

### F12. Browser storage gives up a person's media before a cache

- Evidence (survey): `persist()`'s answer is ignored; `estimate()` is used only to drop synced `media/`; baked
  frames are never candidates; a quota error on a cache file puts the tab in `unsaved`.
- Recommendation: [decision D4](frame-supply.md#decisions).

### F13. The classes are not what orders the work

- **Closed in part**: a decoder waiting for its turn now waits with what its clip needs at the moment, is said to be
  waited on before the frame is asked for, and stops waiting when the clip is closed (`engine/src/media/ahead.rs`
  `Turns::take`, `formal/frame-supply/DecodeTurns.tla`). Nothing rises by waiting ([D7](frame-supply.md#decisions)).
  Open: the proxy jobs' own classes, the web bakers.
- Evidence: `engine/src/memory.rs:30-45` (direct) has six classes where `resources.md` has five;
  `engine/src/media/ahead.rs:196-218` (direct) `Turns::take` is strict with nothing that lets an old waiter through;
  (survey) `Reader::frame` and `enter` ask before they urge, so a turn can be taken as not urgent, and a `Due` is
  fixed when taken; a waiter cannot be cancelled; `ops/proxy-jobs.ts` (direct) has its own `asked | later | extra`;
  the web bakers do not go through `studio/background.ts`, have no class, share the engine's one request queue and
  are not paused during an export.
- Impact: a scrub can wait behind work for later; an export and a bake pull against each other (#2379).
- Recommendation: one mapping from every local word to the five classes
  ([design](frame-supply.md#classes)); urge before ask; a cancel for every waiter.

### F14. A page frame's name leaves out the page renderer

- **Closed**: the version of CEF is in the name (`RENDERER`, held to engine/Cargo.toml by a test), and a page seen
  reading a file from outside its folder keeps no frame, as one that loads from the web (F24).
- Evidence (direct): `engine/src/outside/mod.rs:103-128` hashes a frame version, the shim's text, the folder's
  hash, the src, the CSS size, the scale, the rate, the frame, the length, the parameters and export or preview.
  It has no version of the page renderer (CEF), and (survey) the folder hash covers the page's own folder only.
- Impact (suspected): after the renderer is updated, or a file the page reads from elsewhere changes, an old
  picture is reused.
- Recommendation: add the renderer's version to the name; hash what the page actually loaded.

### F24. A local page that is not exact is kept

- **Closed**: the shim seeds `crypto.getRandomValues` and `crypto.randomUUID` too, and a page seen loading from the
  web or starting real-time work is not kept (`OutsideRenderer::live`, `__moga.live()`). Open, as the standing check:
  drawing one kept frame in many again and comparing.
- Evidence (direct): `outside::kept` (`engine/src/outside/mod.rs:94-96`) refuses only an `http(s)` src. A page in
  the project that loads from the network, starts a worker or opens a socket when it runs is kept like any other.
  The lint sees it in the page's text (`html/network`, a warning; `html/clock`, for review;
  `engine/format/src/html_page.rs:394,420`) and the cache never asks the lint. `engine/src/outside/shim.js` (direct)
  puts the frame clock under `requestAnimationFrame`, the timers, `performance.now`, `Date` and animations and
  seeds `Math.random`; it does not touch `crypto.getRandomValues` or `crypto.randomUUID`. The `html/unexact` check
  (`engine/src/bin/moga-gpu.rs:1064-1113`) is optional and its result is kept nowhere.
- Trigger: such a page, played twice.
- Impact (suspected, not run): the first drawing's picture is shown from then on, in previews and, through the
  page-frame store, in a later export of the same quality. Today narrower than it reads: native keeps no whole
  frame with a page (F1), so this is the page-frame store alone; it widens when F1 is fixed.
- Recommendation: [the rule for pages](frame-supply.md#pages): kept by default; not kept when seen leaving the
  project or starting real-time work, where it happens; the shim seeds what it misses; a sampled second drawing
  as the standing check.

## P2

### F15. Quality is in one cache's names and not the other's

- **Closed** by #2407: a whole frame's name says it is a preview's. Motion blur turned off is in what the frame
  draws, which names it (#2533).
- Evidence (direct): a page frame's name has the CSS size, the scale and export or preview
  (`engine/src/outside/mod.rs:114,126`); a preview looks for an export's frame first and then its own
  (`engine/src/outside/handed.rs:258-262`), and an export for its own only. A whole frame's name on disk has width,
  height, format and the engine's version (`engine/src/frame_cache/disk.rs:93-111`) and nothing of who drew it or
  with what preview settings; what keeps a preview's whole frame out of an export is that an export never looks
  ("Exports never use it", `engine/src/frame_cache.rs:27`). (survey) The web export runs its own engine and does
  not read the whole-frame store.
- Correction: an earlier wording of this finding and of D6 said the page-frame store already lets an export read a
  preview's frames. It does not; it is the other way round.
- Impact: sound today. The day an export is allowed to read kept whole frames (D6), or a page's preview frame is
  inside a kept whole frame (F1 fixed), the name must say who drew it or a preview's frame is exported.
- Model: `PreviewFrame` → `ExportExact` (192 states); `Unkeyed`, `BothWays` → `ExportSharp`. Monkey: `exportOwn`,
  `quality` off.
- Recommendation: [quality in every name](frame-supply.md#quality); an export reads only an export's.

### F23. The picked preview resolution does not reach the engine

- **Closed** by #2407: the native and web stages draw, keep and bake at the picked share of the composition's pixels.
- Evidence (direct): `studio/features/preview-quality.ts` and `core/bake-scale.ts` give five steps from full to a
  sixteenth; `studio/features/preview-stage.ts:639,670` sends `previewScale` to the older runtime
  (`runtime/code.ts`, `runtime/host.ts`, `runtime/runtime.ts`); a search of `runtime/engine-*`, `engine/src` and
  `studio/ext` finds no reader of it. The engine can draw at another size (`engine/src/protocol.rs:29,233`, "a
  render's scale").
- Impact: on the engine's stage a person who picks a quarter gets full-size frames, their cost and their cache
  bytes (sixteen times a quarter's).
- Recommendation: carry it as the frame's size, with the rules for standing in and for what goes first in
  [quality](frame-supply.md#quality).

### F16. Looking ahead is decided in three places

- Evidence (survey): the depth of read-ahead comes from the decoder's own count, the ledger's room and the stage's
  `frame + 1`, which is wrong at any speed but 1; `tend` stops at the first frame without room and drops the rest;
  a paused read asks once; the cap of 16 files applies only inside the bake loop; the "heavy second" rule
  (`HEAVY = 0.1`, half the frames counted) differs between web and native and counts only a page as late.
- Recommendation: one window around the playhead ([design](frame-supply.md#window)); PR #2386 builds it for native.

### F17. The drawing thread waits

- Evidence (survey): `hand_copies` waits without limit; a page frame is read from disk on the drawing thread; a
  store that fails is tried again at every `show` with no wait between.
- Recommendation: no wait without a limit on the path of class `now`; back off a failing store.

### F18. Cores

- Evidence: `ops/proxy-jobs.ts:115` (direct) reads `os.availableParallelism()` itself; (survey) the Rust entry has
  no `cores` field; `lower()` does nothing on Android and wasm; software decode on macOS is not capped.
- Recommendation: [design](frame-supply.md#accounts), cores row.

### F19. Root-relative addresses break a project opened by id (web)

- **Closed**: the web stage reads its project's media, pages, folders and baked frames under the project's own address
  (`root`, `runtime/engine-serve.ts`). Before, a project served at `/p/<id>/` asked the server's first project for them,
  which could answer with a page or a clip of the same name.
- Evidence (survey): bake addresses start at `/`, wrong under `/p/<id>`.
- Recommendation: resolve against the project's base.

## P3

### F20. `formal/*/check.mjs` does not run on Windows

- **Closed**: every one takes its folder from `import.meta.dirname`.
- Evidence (**ran**): `new URL(import.meta.url).pathname` gives `/E:/…`; with it `formal/frame-supply/check.mjs`
  printed "TLC did not finish"; with `fileURLToPath` it runs. The other `check.mjs` files use the first form and
  were not run here.
- Recommendation: `fileURLToPath` everywhere; one line each.

### F21. Documents that say what is no longer so

- `docs/decisions/gpu-engine.md:384-385` ("draws no pages yet") against `:510-513` (direct);
  `resources.md:3` against `:88` and `:145-147`; `resources.md:18` names `AHEAD_BYTES`; five classes against six;
  `media.md:3,146-148,369`; `web.md:3,289` against `:311-312`; `timeline.md:865-869`; `0011` speaks of
  `now/soon/later` (survey).
- #2102 describes "one Node process keeps the account"; what was built is a file per process. #2091 and #2094 are
  open though the documents say built.
- `gpu-engine.md` item 12.2 says FilmCraft bakes past 1.5 × the frame time; in its source (`323d345`,
  `crates/render/src/preview.rs`) that figure only colours the render bar from an estimate, and nothing is baked
  by it ([practice](frame-supply.md#practice-frames)).
- `design/axioms.json` has **no FR and no DP for resources**; `engine/` belongs to no DP; `ops/memory.ts` and
  `ops/disk-budget.ts` sit under DP1 and `ops/memory-ledger.ts`, `ops/memory-lease.ts`, `ops/cores.ts`,
  `ops/proxy-jobs.ts` under DP4, above the stage (DP2) that must borrow from them.
- Recommendation: [the proposed FR18](frame-supply.md#axioms); fix each sentence when its mechanism changes.

### F22. The fast tests need a build that a fresh checkout lacks

- Evidence (ran): `test/large-project.ts` loads `engine/format/dist/moga_format.js`, absent until the format is
  built, so any test that takes `seeded` from it fails on a fresh worktree. `test/monkey/frame-supply.ts` carries
  its own copy of the generator for that reason.

## What is sound and stays

| Design                                                                                           | Where                                        | Why it stays                                                                 |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------- | ---------------------------------------------------------------------------- |
| Five priority classes, one meaning everywhere                                                    | `resources.md#classes`                       | the only thing every part can agree on without knowing the others            |
| An account per resource, and the lint `sched/account` whose count may only go down               | `scripts/sched-lint.ts`, `design/sched.json` | a new feature cannot bring its own budget                                    |
| A charge that gives back when dropped                                                            | `engine/src/memory.rs`                       | no path forgets to return                                                    |
| Place keys, headroom of one eighth, `give_way` from the least pressing                           | `engine/src/frame_cache.rs`                  | undo finds the old frame; an edit never shows it                             |
| Write beside the name, then move; a permit per folder; never sweep what was used in five minutes | `ops/cache-store.ts`                         | a crash leaves no half file under a real name                                |
| Keep order, floor and shares for a project's caches                                              | `ops/disk-budget.ts`                         | a person's work outlives a cache                                             |
| Two places for the hardware decoder; lowering background work per system                         | `ops/cores.ts`, `engine/src/cpu.rs`          | the window keeps a decoder and a core                                        |
| A file per process for the device's memory, a dead one removed                                   | `ops/memory-ledger.ts`                       | no process to keep alive; PR #2358 makes it race-free                        |
| An export draws its own frames and never a proxy                                                 | `formal/media`, `formal/export`              | C2: the same input gives the same frames                                     |
| Every guard has a model with a switch that turns it off                                          | `formal/*`                                   | a rule nobody can remove by accident                                         |
| The window around the playhead, read `epoch` and write `generation` (PR #2386, not merged)       | `formal/frame-disk` there                    | the right shape for F16; M2 Pro: 1800/1800 acknowledged, 1799 hits on reopen |
