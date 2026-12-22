# Frame supply: one account, one path for a frame

Date: 2026-12-22 · Status: **proposed**. Nothing here is built by this document; what exists today, and where it
falls short, is in [the audit](frame-supply-audit.md). The classes and the accounts of
[resources.md](resources.md) are accepted and are not changed, only completed. Parent: #2100.

This is the whole mechanism in one place: who lends memory, video memory, cores, the hardware decoder, disk and
browser storage; and every step a frame takes from decode to the screen, the caches and an export. It is written so
that someone who was not there can build from it. Each requirement leads to a design parameter, a rule that must
hold, a model that checks the rule and a monkey that walks it ([the table](#trace)); where one of those is missing
it says so.

The models (`formal/frame-supply`), the monkey (`test/frame-supply-monkey.test.ts`) and `pnpm verify:frame-supply`
named below are on the branch `docs/resource-pipeline-audit` and follow in a pull request of their own; the runs
reported in §8 were made there.

## 1. Axiomatic design

<a id="axioms"></a>

### 1.1 Need, constraints

`design/axioms.json` gives the need ("Make motion graphics easy to adjust: agents do most of the work, people steer
and approve") and C1–C4. Two needs behind this document follow from it:

- **CN-a** A person scrubs, plays and edits without waiting, while an export, a bake and an agent work beside them.
- **CN-b** What a person sees and what an export writes is always the document as it is now, never an older one.

Constraints, besides C1 (no display, no GPU needed) and C2 (the same input gives the same frames):

|     | Constraint                                                                                   | Follows from                                           |
| --- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| RC1 | The device is shared with programs MOGA does not own; a budget is a share, never the machine | `ops/memory.ts` (cap, or half)                         |
| RC2 | Several MOGA processes run at once and any of them may die without a word                    | native window, `moga-gpu`, the page process, Node jobs |
| RC3 | No process must be kept alive for the others to work                                         | no daemon to install or restart                        |
| RC4 | The web trial has no process of its own, one tab's storage, and a quota it does not set      | FR9                                                    |
| RC5 | A cache is never the only copy of anything                                                   | a person's work outlives every cache                   |

### 1.2 Where it sits among the existing FRs

Today resources have **no FR and no DP**; their files are owned by DP1 and DP4 and the Rust engine by nobody
([audit F21](frame-supply-audit.md#p3)). Proposed, with no number reused (FR1–FR17 exist; FR2 has no children yet;
FR4 has FR4.1 and FR4.2):

|                                                                                    | Requirement (what, never how)                                                                                              | Design parameter                                                                                                                                        |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **FR18**                                                                           | Let every part of the app work at once on one device, the most pressing first, none taking what a more pressing one needs. | **DP18 Resource accounts**: an account for each kind of resource, one set of priority classes, and the rules for lending, giving back and getting back. |
| **FR2.1–FR2.6** (under FR2, "Show any moment of a video, the same way every time") | below                                                                                                                      | **DP2.1–DP2.6**, the frame supply                                                                                                                       |
| **FR4.3** (under FR4)                                                              | Produce footage whose every frame is exact, whatever else is running or kept.                                              | **DP4.3 Export's own frames**: drawn by the export itself; a kept frame is read only by its exact key and checked.                                      |

**Level.** DP18 depends on nothing and sits at level 1 beside DP1; DP2, DP4, DP7 and DP9 add it to `dependsOn`.
This is what makes the matrix triangular: today the stage (DP2, level 2) would have to import from DP4 (level 4)
to borrow memory, which the design lint forbids, so it does not borrow.

**Files that would move to DP18** (a later change, not this one; other work is in these files now):
`ops/memory.ts`, `ops/memory-ledger.ts`, `ops/memory-lease.ts`, `ops/cores.ts`, `ops/disk-budget.ts`,
`ops/cache-store.ts`, `studio/background.ts`' class vocabulary, and in the engine `engine/src/memory.rs`,
`engine/src/memory/device.rs`, `engine/src/cpu.rs`, the `Turns` of `engine/src/media/ahead.rs`. `ops/proxy-jobs.ts`
stays in DP4 and borrows. PR #2358 already moves `ops/memory-ledger.ts` to FR1; FR18 is the better home and the
move there is one line when this is accepted.

### 1.3 FR18 decomposed

|        | Requirement                                                            | Design parameter                                                                    | Process variable (where it is, or will be)                                                                     |
| ------ | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| FR18.1 | Know how much of each resource this device can lend.                   | DP18.1 **Budgets**: one figure per account, from the device and a person's setting. | `ops/memory.ts`, `ops/cores.ts` `keptCores`, `ops/disk-budget.ts` `cacheTotal`; video memory: [D2](#decisions) |
| FR18.2 | Rank all work by how soon a person needs its result.                   | DP18.2 **Priority classes**: `now`, `ahead`, `asked`, `later`, `upkeep`.            | `resources.md#classes`; the `// sched:` notes                                                                  |
| FR18.3 | Lend no more than there is, across everything running.                 | DP18.3 **The ledger**: say, read, then hold.                                        | `<home>/memory/<pid>.json`; PR #2358's claims                                                                  |
| FR18.4 | Give room to more pressing work when it asks.                          | DP18.4 **Giving back**: `later` and `upkeep` yield; a tick while idle.              | `give_way`, `askBack`; the idle tick is new                                                                    |
| FR18.5 | Get back what a part that died was holding.                            | DP18.5 **The sweep**: a dead holder's entry is dropped by whoever reads it.         | `ops/memory-ledger.ts`; `sweepFolder` for `*.part`                                                             |
| FR18.6 | Keep what is stored for reuse within a total a person can see and set. | DP18.6 **One disk total** with a keep order and a floor.                            | `ops/disk-budget.ts`; across projects: #2380                                                                   |
| FR18.7 | Tell a person when work is slowed or refused for want of room.         | DP18.7 **Pressure, said**: an error with a reason and the cache bar.                | `media/memory` (PR #2358), cache bar                                                                           |

Design matrix (X: the requirement needs that parameter):

|        | DP18.1 | DP18.2 | DP18.3 | DP18.4 | DP18.5 | DP18.6 | DP18.7 |
| ------ | :----: | :----: | :----: | :----: | :----: | :----: | :----: |
| FR18.1 |   X    |        |        |        |        |        |        |
| FR18.2 |        |   X    |        |        |        |        |        |
| FR18.3 |   X    |   X    |   X    |        |        |        |        |
| FR18.4 |        |   X    |   X    |   X    |        |        |        |
| FR18.5 |        |        |   X    |        |   X    |        |        |
| FR18.6 |   X    |   X    |        |        |   X    |   X    |        |
| FR18.7 |        |        |   X    |   X    |        |   X    |   X    |

Lower-triangular: **decoupled**. Build in this order; a budget or a class can change without touching the ledger's
protocol. Today it is **coupled** in one place: the size of what `later` may hold is worked out separately in the
frame cache, the layer cache and the Node pool ("used minus what is below `later`" is written three times, the
seven-eighths limit twice), so changing the rule of FR18.4 means changing three budgets. Resolved by DP18.4 owning
that sum and the caches asking it.

### 1.4 The frame supply decomposed

|       | Requirement                                                                       | Design parameter                                                                                                                                   |
| ----- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR2.1 | Show the frame under the playhead before anything else is worked on.              | DP2.1 **The `now` path**: draw, its decode and its pages are class `now`, wait for nothing without a limit, and urge before they ask.              |
| FR2.2 | Never show or keep a picture made for a document that has since changed.          | DP2.2 **Tags**: every ask carries (generation, what is asked, frame); the answer repeats it; one for something else is dropped and the view woken. |
| FR2.3 | Use a frame already made instead of making it again.                              | DP2.3 **Tiers by content key**: layers, whole frames on the GPU, whole frames on disk; a frame enters a tier only if it is **exact**.              |
| FR2.4 | Have the frames a person is about to see ready before they are needed.            | DP2.4 **The window**: one span around the playhead that pre-decode, page asks and disk reads all follow.                                           |
| FR2.5 | Make frames that are slow to draw ahead of time, when nobody is waiting.          | DP2.5 **Baking**: layers, pages and whole frames, class `later`, key taken at the start.                                                           |
| FR2.6 | Keep frames made across closing and opening again, and never trust a damaged one. | DP2.6 **The disk tier**: written beside its name and moved, counted on a receipt, checked on read.                                                 |

|       | DP18 | DP2.1 | DP2.2 | DP2.3 | DP2.4 | DP2.5 | DP2.6 |
| ----- | :--: | :---: | :---: | :---: | :---: | :---: | :---: |
| FR2.1 |  X   |   X   |       |       |       |       |       |
| FR2.2 |      |   X   |   X   |       |       |       |       |
| FR2.3 |  X   |       |   X   |   X   |       |       |       |
| FR2.4 |  X   |   X   |   X   |   X   |   X   |       |       |
| FR2.5 |  X   |       |   X   |   X   |   X   |   X   |       |
| FR2.6 |  X   |       |   X   |   X   |       |   X   |   X   |
| FR4.3 |  X   |       |   X   |   X   |       |       |   X   |

Lower-triangular: **decoupled**, as designed. **As built it is coupled**, in three places, and each is an audit
finding:

- FR2.3 ↔ DP2.5 and DP2.6: "exact" is decided again by the baker, by the disk writer and by the native admission,
  each with its own rule (F1, F4, F6). Resolved by DP2.2 working it out once, at the draw, and the tiers only
  reading it.
- FR2.4 ↔ three mechanisms that each pick a depth (F16). Resolved by DP2.4 being the one window.
- FR2.1 ↔ DP2.5: a bake shares the engine's one request queue with the draw and is not ranked (F13). Resolved by
  DP18.2 ranking every request.

One coupling is **accepted**: the window's depth (DP2.4) follows the room the ledger has (DP18.4). It is a
dependency on a lower level, so the order of design holds, but a change to the giving-back rule changes how far
ahead a person can play smoothly. The acceptance figures of §7 are where that shows.

## 2. The accounts

<a id="accounts"></a>

### 2.1 Classes

<a id="classes"></a>

Five, as accepted. Every other word in the code maps to one of them:

| Class    | Means                                            | Local words that mean it                                                                                            |
| -------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `now`    | the frame on screen, a person's hand             | engine `Now`; `urge`; background `rush`                                                                             |
| `ahead`  | what the next second of playback needs           | engine `Ahead`; pre-decode; the page for frame + 1                                                                  |
| `asked`  | a job a person or an agent started and waits for | engine `Asked`; proxy jobs `asked`; export                                                                          |
| `later`  | work nobody waits for, useful if it finishes     | engine `Later`, **`Layers`**; proxy jobs `later`, `extra`; every bake; frames kept; background `quiet`, `alongside` |
| `upkeep` | tidying                                          | engine `Upkeep`; sweeps, prunes                                                                                     |

`Layers` is the engine's sixth class (F13). It stays as a **sub-rank inside `later`** (layers are given back after
whole frames, because one layer serves many frames); to another process it is `later`.

Within a class, first come first served. Between classes, strict: nothing ages into a higher class. What keeps a
lower class from waiting for ever is not ageing but the two reserves of §2.3.

### 2.2 One row per resource

| Resource             | Who keeps the account                                                                                       | Budget comes from                                        | Lent in                | Preempts                                                                         | Across processes                                                | After a crash                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------- |
| **Memory**           | each process's ledger (`engine/src/memory.rs`, `ops/memory-lease.ts`) under the device's (`<home>/memory/`) | the cap a person set, or half the machine, less `UI_GIB` | MiB, by class          | `later`, `upkeep` give back on ask and on the idle tick                          | say, read, hold (§2.3)                                          | entry of a dead pid dropped by any reader       |
| **Video memory**     | the process that owns the device ([D2](#decisions))                                                         | what the system reports for this process                 | MiB, by class          | whole frames, then layers                                                        | the system arbitrates; each process stays inside its own figure | the system frees it                             |
| **Cores**            | `ops/cores.ts`                                                                                              | `keptCores`: all but what the window keeps               | whole cores, `shareOf` | background threads are lowered (`cpu.rs`), not stopped                           | a `cores` figure in the same entry as memory                    | with the entry                                  |
| **Hardware decoder** | `places` in the engine                                                                                      | 2 (`PLACES`), fewer if the adapter says so               | a place                | `now` takes a place from `ahead`; software decode is the way down                | per process today; the window keeps one                         | the system frees it                             |
| **Decode turns**     | `Turns`                                                                                                     | one decoder at a time per file                           | a turn, by `Due`       | urge before ask; a waiter can be cancelled                                       | none needed                                                     | none needed                                     |
| **Cache disk**       | `ops/disk-budget.ts` + `ops/cache-store.ts`                                                                 | 15 % of the disk, 8–80 GiB, a floor of 256 MiB free      | bytes, per cache share | prune in `KEEP_ORDER`, never what was used in five minutes                       | one total for the device (#2380); a permit per folder           | `*.part` older than the in-use time swept       |
| **Browser storage**  | the tab (RC4)                                                                                               | `estimate()`, and whether `persist()` was granted        | bytes                  | caches first, synced media next, never what is not yet synced ([D4](#decisions)) | one tab owns a project's mirror (`formal/opfs`)                 | a file not whole fails its check and is dropped |

### 2.3 The memory account's protocol

<a id="account"></a>

Model: `formal/frame-supply/Lending.tla`. A process that wants memory:

1. **Reads** what the others say they hold.
2. **Says** what it is about to hold (its entry), but only if it read since it last settled, and not while one as
   pressing or more is still waiting (courtesy: without it two jobs of the same class announce against each other
   for ever, `NoCourtesy`).
3. **Reads again**, and **holds** if the total still fits; otherwise it **takes back** what it said.

So a holding is always said before it is held (`Told`), and two that say at once both see each other
(`ReadThenTake` is today's order and over-lends).

Two reserves keep everything moving without ageing:

- **The `now` reserve** (`NOW_RESERVE_GIB`, 0.25): the window's frame is counted only against it, and jobs only
  against the rest. A job never waits on what the window holds for a moment, and the window never waits on a job.
- **The ration**: an `asked` job that cannot fit, with nothing for `later` left to give back, goes on with one
  unit, **said like any other holding**. Today's first page is the same idea but is not counted
  (`ops/memory-lease.ts:105-107`); PR #2358 counts it ("one emergency page per account").

The bound that holds is therefore `firm ≤ budget`, `now ≤ reserve`, `total ≤ budget + reserve + one ration`
(`NoOverLend`). It is a bound on what is **said**, not on what the system measures (F9 lists what is unsaid).

**Giving back.** When a process sees it is over, or another of a higher class waiting, it drops `upkeep`, then
`later` (a bake in progress, writes on their way, whole frames longest unused, then layers). It does so on every
draw **and on a tick while idle** (F8). A process that does not give back leaves an `asked` job waiting for ever
(`NoGiveBack`).

**Getting back.** An entry whose process is gone is dropped by whoever reads it. "Gone" is decided by what the
system answers, never by a guess:

| The system says                                                                                                                       | Meaning               | The reader                      |
| ------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------- |
| no such process (Windows `ERROR_INVALID_PARAMETER` from `OpenProcess`, or an exit code that is not `STILL_ACTIVE`; elsewhere `ESRCH`) | gone                  | drops the entry                 |
| not allowed (Windows `ERROR_ACCESS_DENIED`; elsewhere `EPERM`)                                                                        | alive, another user's | counts it while it is fresh     |
| anything else                                                                                                                         | cannot tell           | **counts it while it is fresh** |

"Cannot tell" is never read as gone: a live process left out is an account lent twice. The cost is a dead entry
counted until `STALE_MS`, which is why the first row must be right. A number is used again by the system, so an
entry also carries **when its process started**, and a reader that can ask the system for the start time of the
process now under that number drops the entry when the two differ; a process that finds an entry under its own
number from before it started overwrites it. Without the sweep the room never returns (`NoSweep`).

Today (F5): the Node reader removes a dead process's entry (`ops/memory-ledger.ts:56-57`); the Rust reader removes
nothing and on Windows counts every failure of `OpenProcess` as alive (`engine/src/memory/device.rs:104-107`), so a
dead entry is counted for up to six hours **only while no Node process is reading**; no entry carries a start time.

**Counting.** One rule for both readers, Node and Rust: another process counts for its `mib − later`, and a window
only for what it holds past `UI_GIB`.

**Members.** Every process that holds more than a few MiB has an entry: the window, `moga-gpu` in each of its
roles, `moga-play`, the page process, each Node job.

How this stands beside PR #2358's `formal/device-memory` (not merged): its models cover claims that cannot be
changed and the one emergency page; `Lending` adds the classes, giving back, the dead holder and the liveness.
When #2358 lands, `ReadThenTake` and `UnsaidFirst` duplicate its negatives and can go; the rest stays.

### 2.4 Pressure

Three sources, one response:

| Source                                                                   | Seen by                                                  | Response                                                                                            |
| ------------------------------------------------------------------------ | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| The ledger says less (another process took, or a person lowered the cap) | the read at each draw or idle tick                       | give back down to the new figure                                                                    |
| The system says memory is low                                            | its signal, where there is one ([platforms](#platforms)) | drop all of `later` and `upkeep`, lower the window's depth to one second                            |
| A hold is refused                                                        | the caller                                               | `now`: draw anyway inside the reserve; `ahead`: skip; `asked`: wait, then the ration; `later`: stop |

Coming back up is slow on purpose: depth grows one step per second without a refusal, so a figure that flickers
does not make the cache fill and empty.

### 2.5 One disk total for all of MOGA

<a id="disk-total"></a>

FR18.6, D5. Today a project's caches share one figure (`ops/disk-budget.ts`, accepted, #2105) and nothing spans
projects (#2380). **The device's total takes the place of the project's**: a project has no figure of its own, as
in every editor surveyed that has a limit at all. What stays from #2105 is the order in which kinds are given up
(`KEEP_ORDER`) and the shares between kinds, now of the device's total. The rules below are the ones long-lived caches converge on ([practice](#practice-disk)); each
names who does it.

1. **One figure for everything kept for reuse**, across every project: whole frames, page frames, layers, proxies,
   thumbnails, anything that can be made again. Default from the volume, as now (15 %, 8–80 GiB); a person can set
   it and see it. (After Effects: 10 % of the volume up to 100 GB; Premiere's option: 10 %; EffectCraft: 20 GB; Nuke:
   10 GB.)
2. **And room kept free** (D5b), in two ways: a floor of free space that is never eaten, and cleaning down to
   nine tenths (rule 5), so that a burst of writes lands in room already there, not on a full disk. Today 256 MiB. Others keep far more: After Effects 10 GB
   above its cache, EffectCraft 5 % of the disk between 2 and 10 GB, Docker 20 GB. **Recommended: 5 % of the
   volume, at least 2 GiB and at most 10 GiB.** A write that would cross it is refused before any work is done.
3. **Last use is kept by the cache itself**: a hit sets the file's modified time (Bazel, ccache, EffectCraft), never
   the access time, which systems turn off. This is what makes "least recently used" true; today a read on the web
   never touches it (F11).
4. **What goes first**, in tiers, least recently used within a tier (Docker's policy is tiered the same way):
   half-written files past the in-use time; entries no running version can read (another engine version in the
   name); then by kind in `KEEP_ORDER`. Never: a person's media (RC5), anything used in the last five minutes, the
   open projects' playhead windows.
5. **Down to nine tenths, not to the line**, so one write does not start one sweep (EffectCraft 90 %, FilmCraft
   80 %).
6. **Off the path of a person's hand.** A writer checks the floor and makes room for its own entry; the full sweep
   is `upkeep`, at start and when idle (Bazel after five idle minutes; Premiere ten minutes after launch, then
   weekly; Cargo once a day). **One sweeper at a time**, by a lock file; a process that cannot take the lock skips
   (Cargo), writers never wait on it, and a reader that finds a file gone has a miss (Bazel). The total can
   overshoot by what is written between two sweeps; the floor cannot.
7. **Kept only if it pays**: a frame is written when drawing it again costs more than reading it back (After
   Effects; EffectCraft's `pays_off`). A second that played on time is not baked.
8. **Seen and emptied by a person**: the size, where it is, what each kind and each project holds, and Empty (all,
   one project, or only what nothing can read any more). Every editor surveyed has the command; none hides it.
9. **Whole or absent**: beside the name, then moved; a check on read; the version in the name (§3.1).
10. **A full disk is said once** and the frame stays in memory; nothing counts as stored (FR18.7).

**D5a, where the caches live.** Two schools, both in use:

|                                  | In the project (today: `out/baked/`)                                               | One folder in the system's cache place, named by content                |
| -------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Who                              | Final Cut Pro (in the library), Resolve (per project), FilmCraft's previews        | After Effects, Nuke, EffectCraft, every build cache                     |
| Total across projects            | needs a list of every project's folder; a moved or deleted project is lost from it | one folder, one sweep                                                   |
| Same content in two projects     | kept twice                                                                         | kept once                                                               |
| Copy, sync or zip a project      | carries the cache unless left out                                                  | carries none                                                            |
| The system's own rules           | none apply                                                                         | not backed up; the place a person and the system expect to be purgeable |
| Move a project to another device | the cache comes along (if the engine version matches)                              | made again                                                              |

**Recommended: the one folder**, reached in two steps: first a list of the projects' cache folders in the MOGA home
with one sweeper over them (no file moves; closes #2380), then the move. A person may place the folder on another
volume. The web keeps what it has (one origin's storage, D4).

On the web: `estimate()` is the budget; caches are best-effort data and are the first to go; persistence is asked
for when a person saves work not yet synced, inside their gesture, not at load ([practice](#practice-disk)); every
write catches the quota error and treats it as "refused", never as "unsaved" for a cache (F12).

## 3. A frame, end to end

<a id="frames"></a>

Model: `formal/frame-supply/FrameSupply.tla`.

```
document ──edit──▶ generation g
                        │
          ┌─────────────┼───────────────┐
          ▼             ▼               ▼
      decode         pages          layers        each ask tagged (g, what, frame)
   (turns, places) (page process)  (steady els.)
          └─────────────┼───────────────┘
                        ▼
                      draw ──▶ exact? ──no──▶ screen (shown as not final), ask again
                        │ yes
                        ├──▶ screen
                        ├──▶ whole frames on the GPU ──▶ read back ──▶ disk (beside, move, receipt)
                        └──▶ export draws its own; reads disk by exact key, checked
```

**Generation** (GLOSSARY): a count that rises with every change that can change a pixel: an edit, an undo, a switch of
composition, a replaced media file, a tuned page. **Exact** (GLOSSARY, exact frame): every part of the frame answered for this generation
and this frame. It is worked out once, at the draw, and carried with the frame.

### 3.1 The tiers

| Tier                                                 | Key                                                                                                                                  | Admitted when                                                                          | Evicted                                                                        | Cancelled                                       | On a new generation                                                                         |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **Decoded frames** (pre-decode, `ahead.rs`)          | file identity, time                                                                                                                  | inside the window and the ledger has room (`ahead`)                                    | when the window moves on; first when memory is short                           | by moving the window; a waiter can be cancelled | kept: a decoded frame does not depend on the document, only a replaced file changes its key |
| **Layer cache** (steady elements)                    | what the layer's pixels depend on                                                                                                    | the element is steady and it was drawn                                                 | after whole frames, longest unused first                                       | n/a                                             | a changed element has a new key; the old one ages out                                       |
| **Whole frames on the GPU** (`FrameCache`)           | place key (where, which edit) and content key (everything the pixels depend on, pages included)                                      | the frame is exact; room within the headroom (one eighth kept free)                    | longest unused; all of it under pressure                                       | a bake stops when its generation passes         | not found under the new key; **an undo finds it again under the old one**                   |
| **Read-back queue**                                  | content key                                                                                                                          | a kept frame not yet on disk; at most `IN_FLIGHT` (3), each charged `later`            | dropped under pressure (written again later)                                   | with its frame                                  | a write under an old key is still true to that key; it may finish                           |
| **Whole frames on disk** (`out/baked/engine/`, MOG2) | content key                                                                                                                          | the store answered that it took these bytes; or the file was read and passed its check | by the disk total, in keep order, never one used in five minutes or on its way | a file beside the name is removed               | nothing to do: the key says what it shows                                                   |
| **Page frames on disk** (`out/baked/pages/`)         | page folder's content, frame, CSS size, scale, export or preview, the shim's text; **the page renderer's version to be added** (F14) | the page said this frame is final                                                      | as above                                                                       | as above                                        | a tuned or edited page has a new key                                                        |
| **Browser mirror** (web)                             | as the two disk tiers                                                                                                                | as the disk tiers, through a relay that carries method and body (F3)                   | caches before media ([D4](#decisions))                                         | n/a                                             | as the disk tiers                                                                           |

Four rules cover every row, and each has a model switch and a monkey guard:

1. **Tagged**: no answer is used unless it names what was asked (`UntaggedPage`); a dropped one wakes the view
   (`DroppedQuietly`).
2. **Whole**: nothing not exact is admitted anywhere (`PartKept`), under the key taken when the work began
   (`KeyAtEnd`).
3. **Receipt**: a write counts when the store says it took those bytes (`AnyAnswer`); it is written beside its name
   and moved (`InPlace`).
4. **Checked**: a file read back is verified before use, and a bad one removed (`Unchecked`).
5. **Named by quality**: who it was drawn for and at what size are in the name ([§3.5](#quality); `Unkeyed`).

### 3.2 The window

<a id="window"></a>

One span around the playhead, in frames, that everything which looks ahead follows:

- **Playing**: from the playhead forward by the depth the ledger allows (at the speed and direction of play, not
  `frame + 1`), class `ahead`; a short span behind for a step back.
- **Resting**: the frame under the playhead first (`now`), then outward both ways (`later`), then the rest of the
  composition as a bake.
- **Scrubbing**: only the frame under the hand; the window is rebuilt when the hand rests.

Pre-decode, page asks, disk reads and the whole-frame fill take their range from it. When a frame in it has no
room, the fill **skips it and goes on**, and comes back when room returns (today `tend` stops at the first, F16).
PR #2386 builds this for the native stage without pages (`FrameWindow.tla`, `PausedRead.tla`); pages join it once
they are tagged (F1, F2). The order is the one #2385 points at: the current frame, then nearby, then the fill.

### 3.3 Baking

Three kinds, all `later`, all through the same queue as other background work (`studio/background.ts`), all paused
while a person's hand is down and while an export runs unless the ledger has room for both:

| Bake         | Makes                                     | Triggered by                                                       |
| ------------ | ----------------------------------------- | ------------------------------------------------------------------ |
| Layers       | a steady element's picture                | drawing it once                                                    |
| Page frames  | each frame of a page, by the page process | the window, then the fill                                          |
| Whole frames | the composed frame                        | the window, then the fill; a second that played late is done first |

"Played late" counts any part that was late, decode included, with one rule on web and native (F16).

### 3.4 Export

An export is `asked`. **It draws every frame itself** (C2) and reads no kept whole frame, never another process's
memory, and never a proxy (`formal/media`): a wrong frame in a finished film costs more than the time saved, and
one rule is easier to keep true than a list of exceptions. Both open editors do the same, each with caches of its
own for the run. `PreviewFrame` and `BothWays` are the models' controls.

**A page is the exception, and is treated as a picture sequence** (agreed 2026-12-22). A Code layer is drawn by
another program, one frame at a time; kept, it is to the engine what a sequence of pictures on disk is: an input,
not a cache of the engine's own work. An export reads a page's frame from disk when all of these hold, and draws
it otherwise:

1. it is kept under **an export's name** (the composition's own size and scale, never a preview's), which only an
   export can have written (`engine/src/outside/cache.rs:195`);
2. the name covers everything that decides its pixels: the page's files, its parameters at that frame, the frame,
   the shim, and the page renderer's version (F14, still to add);
3. the page may be kept at all ([§3.6](#pages));
4. the file passes its check on read;
5. a person can make an export draw everything again (Empty, or a "draw pages again" choice on the export).

This is how finished intermediates are used elsewhere ([practice](#practice-frames)): made once at final quality,
named by their inputs, read by the final render. It is not how preview caches are used, which no product reads in
a final render unless a person turns that on.

Later, if needed (D6 b): a switch on the export, off by default, that lets it read whole frames kept under an
export's name, for the film exported again after a small change. Premiere has the switch ("Use Previews", off
unless the export matches the sequence's settings) and a long record of reports that it is not honoured, which is
the cost of the second path. Frames an export draws are stored under an export's name from the start, so the
switch needs no new names.

### 3.5 Quality

<a id="quality"></a>

Model: `formal/frame-supply/Quality.tla`. D6. A frame's **quality** is who it was drawn for (a preview or an
export), the size it was drawn at, and every preview setting that changes a pixel (motion blur level, a proxy in
place of the footage, a draft decode). **Quality is part of the name a frame is kept under, at every tier.**

Today:

| Tier                 | In the name                                                                               | Not in the name                    | Read by an export                                                                                                                                                                                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page frames          | CSS size, scale, export or preview, the shim's text (`engine/src/outside/mod.rs:103-128`) | the page renderer's version (F14)  | its own only; **a preview looks for an export's first, then its own** (`engine/src/outside/handed.rs:258-262`), never the other way                                                                                                                                           |
| Whole frames on disk | width, height, format, the engine's version (`engine/src/frame_cache/disk.rs:93-111`)     | **who drew it**, motion blur level | never: "Exports never use it" (`engine/src/frame_cache.rs:27`)                                                                                                                                                                                                                |
| Preview resolution   | —                                                                                         | —                                  | the picked resolution (`studio/features/preview-quality.ts`, five steps from full to a sixteenth in `core/bake-scale.ts`) reaches only the older runtime (`studio/features/preview-stage.ts:639`); nothing in `runtime/engine-*`, `engine/src` or `studio/ext` reads it (F23) |

So no preview frame reaches an export today, because the export does not look; the name alone would not stop it.
The rules:

1. **An export never reads what a preview kept**, whatever its size (`BothWays`, `Unkeyed`). By default it reads
   no kept whole frame at all (§3.4); where it reads, only under an export's name, checked.
2. **A preview may read an export's frame** when it is set to the composition's own size and to the export's
   settings. One way.
3. **A frame of another quality may stand in** on screen while the right one is drawn (a quarter-size frame scaled
   up after a person picks full), **shown as not exact and never kept under the name of the one it stands for**
   (`StandInKept`). The cache bar counts only frames at the quality now picked.
4. **Changing the resolution is not a new generation**: nothing is dropped, frames at the old size stay under their
   names and are found again when a person switches back.
5. **When room is short, frames at a quality other than the one on screen go first**, then the frames the playhead
   reaches last (EffectCraft's order; it found that plain least-recently-used drops the frames just ahead of the
   playhead).

What each kind of layer does with the picked resolution:

| Kind                                          | Drawn at                              | Name carries                                      | Reuse across resolutions                                                                                                                                                                           |
| --------------------------------------------- | ------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Footage, decoded                              | its own size (or the proxy's)         | the file, and proxy or original                   | the same decoded frame serves every resolution; scaling is the GPU's                                                                                                                               |
| What the engine draws (shapes, text, effects) | the picked size                       | nothing of its own; it is in the whole frame      | none; cheap in proportion to the pixels                                                                                                                                                            |
| Steady layers                                 | the picked size                       | the pixel size                                    | one entry per size; old sizes go first                                                                                                                                                             |
| **Code layers (pages)**                       | CSS size × scale, by the page process | CSS size and scale                                | **none: a page drawn smaller is another drawing** (text, a canvas's own buffer), not the large one scaled; its cost is mostly script, so a lower resolution saves less than it does for the engine |
| Whole frames                                  | the picked size                       | size, format, engine version, **and who drew it** | a stand-in only (rule 3)                                                                                                                                                                           |

A quarter-size frame is a sixteenth of the bytes, so keeping both sizes costs little; the budgets are in bytes and
need no rule per size.

### 3.6 Pages

<a id="pages"></a>

D3. A page is drawn by another program, so "exact" is a property it must have, not one the engine gives it. The
shim gives it to an ordinary page without the page doing anything: `engine/src/outside/shim.js` puts
`requestAnimationFrame`, the timers, `performance.now`, `Date` and the animations' clock on the frame's time and
seeds `Math.random`; `html-pages.md` §1 asks no declaration. So **a page's frames are kept by default.**

What is not kept:

|                                                                                                                    | Today                                                                                                                                                                                                                   | Rule                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A page on the web (`http(s)` src)                                                                                  | not kept: `outside::kept` (`engine/src/outside/mod.rs:94-96`)                                                                                                                                                           | stays                                                                                                                                                                                                                                                                        |
| A local page that loads from the network or starts a worker or a live connection when it runs                      | **kept**: `kept` looks at `src` only. The lint flags it from the page's text (`html/network`, a warning; `html/clock`, for review; `engine/format/src/html_page.rs:394,420`), and the cache does not ask the lint (F24) | not kept. **Seen where it happens**: the page process records a request that leaves the project, a worker, a socket; the page's folder (by its hash) is then marked and its frames dropped. Until that exists, a page with either lint finding is not kept.                  |
| What the shim does not cover: `crypto.getRandomValues` and `crypto.randomUUID` (not in `shim.js`); an audio clock  | kept, and may differ from one drawing to the next                                                                                                                                                                       | the shim seeds them too. The shim's text is in every page frame's name, so old frames are not read as new ones.                                                                                                                                                              |
| A page the `html/unexact` check failed (drawn twice in different orders, pictures differ; `moga-gpu.rs:1064-1113`) | the check is optional and its result is not kept anywhere                                                                                                                                                               | a fail marks the folder as above. The check is too dear to be the way in (it draws everything twice); instead, **as `upkeep`, one kept frame in many is drawn again and compared**, and a difference is `html/unexact` said to the person, the mark set, the frames dropped. |

And, as for every frame, each page must have answered for this generation and this frame (§3.1, rule 1).

What others do ([practice](#practice-frames)): After Effects names a cached result by a hash of every input and
leaves exactness to the effect; EffectCraft keeps a hand-written list of effects that read time, with a test that
the list is complete, and takes a plug-in's word that it is exact, with no check. A check by sampling is more than
either does.

## 4. What happens when

| A person…                                        | Classes at work                       | What gives way                                                                          | What they see                                                                            |
| ------------------------------------------------ | ------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **plays**                                        | draw `now`; window forward `ahead`    | bakes pause; `later` frames given back if `ahead` needs the room                        | frames from memory, else disk, else drawn; a late second is marked for baking            |
| **scrubs**                                       | draw `now` only                       | everything else; waiters for frames left behind are cancelled                           | each frame exact or marked not final, never an older document                            |
| **pauses**                                       | the frame `now`, then outward `later` | nothing                                                                                 | the cache bar fills outward from the playhead                                            |
| **edits** (or undoes, switches, replaces, tunes) | generation rises; draw `now`          | bakes of the old generation stop; their answers are dropped                             | the new frame; after an undo the old frames are found again                              |
| **exports beside a preview**                     | export `asked`, preview as above      | bakes stop; kept frames given back down to what `asked` needs; the window's depth falls | preview stays live, less far ahead; the export does not stall behind the preview's cache |
| **opens a second window**                        | each window `now` inside the reserve  | both hold fewer frames                                                                  | both live                                                                                |
| runs **short of memory**                         | §2.4                                  | `upkeep`, `later`, then depth                                                           | the cache bar empties; a job that cannot start says why (`media/memory`)                 |
| runs **short of disk**                           | writes refused                        | caches pruned in keep order to the floor; then no more writes                           | frames stay in memory only; nothing counts as stored that was not                        |
| **closes and opens again**                       | reads `later`, the playhead's `now`   | —                                                                                       | frames found on disk after their check; a damaged one is made again                      |
| has a process **die**                            | —                                     | its entry and its half-written files are swept                                          | the others get the room back within seconds                                              |

## 5. Systems

<a id="platforms"></a>

|                          | Windows                                                                                                              | macOS                                                                 | Linux                                                  | Web                                 |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------- |
| Memory figure            | available physical memory                                                                                            | free + inactive pages                                                 | `MemAvailable`                                         | none; a fixed budget per tab        |
| Low-memory signal (new)  | the memory resource notification                                                                                     | the dispatch memory-pressure source                                   | pressure stall information, where the kernel has it    | none: only the fixed budget         |
| Video memory             | the adapter's budget per process                                                                                     | the device's recommended working set                                  | no common figure: a fixed share                        | none                                |
| Hardware decoder         | D3D11; admission asks the adapter                                                                                    | VideoToolbox; **no places logic today** (F10)                         | VAAPI, NVDEC; **never asks** (F10)                     | WebCodecs; the browser decides      |
| Lowering background work | below normal, EcoQoS off                                                                                             | QoS class                                                             | nice 10                                                | nothing                             |
| Is a process alive       | `OpenProcess`: no such process is gone, access denied is alive ([§2.3](#account)); start time from `GetProcessTimes` | signal 0: `ESRCH` gone, `EPERM` alive; start time from `proc_pidinfo` | signal 0, as macOS; start time from `/proc/<pid>/stat` | one tab, a lock                     |
| Disk tier                | files                                                                                                                | files                                                                 | files                                                  | the tab's private storage, mirrored |
| Page process             | CEF beside the window                                                                                                | CEF                                                                   | CEF                                                    | the page itself, in a frame         |

Stepping down, in order, on any system: no low-memory signal → the ledger's figure alone; no video memory figure →
a fixed share; no hardware decoder or no place → software decode, with the window shortened; no disk room → memory
tier only; no page answer in time → the frame is shown as not final and never kept. None of these changes a pixel
of an exact frame (C2).

## 6. Decisions for a person

<a id="decisions"></a>

|        | Question                                     | Options                                                                                                                                                                                                                                     | Recommended                                                                                                                                                                                                                                                                                                  |
| ------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **D1** | Who keeps the device's memory account?       | (a) a file per process, read by all (built; PR #2358 makes it race-free) · (b) one broker process that every member registers with (Adobe's memory balancer) · (c) no account, only the system's pressure signals (Chromium)                | **(a), carrying (b)'s fields and with (c) as the backstop.** No product documents (a): it is (b) without the process, chosen for RC3. [Practice](#practice-memory).                                                                                                                                          |
| **D2** | Video memory (#2104)                         | (a) no account, estimates at admission · (b) an account per process against the figure the system gives that process, halved on an out-of-memory error and grown back slowly · (c) one account across processes                             | **(b)**. Every platform gives a figure per process that moves and tells the app to watch it and shed ([practice](#practice-gpu)); (c) needs every driver to report alike, which they do not.                                                                                                                 |
| **D3** | Which frames with a page are kept (#2385)    | (a) none (today, native) · (b) every local page by default; not a page on the web, not one seen loading from the network or starting real-time work, not one the `html/unexact` check failed · (c) only pages that declare themselves exact | **(b)**, direction agreed 2026-12-22. The rule is [§3.6](#pages).                                                                                                                                                                                                                                            |
| **D4** | What browser storage gives up first          | (a) today: synced media first, caches never · (b) caches first, then synced media, never what is not synced; ask to persist and show the answer                                                                                             | **(b)**. RC5.                                                                                                                                                                                                                                                                                                |
| **D5** | Disk total across projects (#2380)           | (a) per project only · (b) one total for all of MOGA on a device and **no figure per project**, least recently used first whatever the project                                                                                              | **(b)**, agreed 2026-12-22: the total is for the device, a project has no budget of its own, and room is kept free rather than filled to the line, with the floor of D5b as recommended (5 % of the volume, 2–10 GiB). The design is [§2.5](#disk-total); still open inside it: where the caches live (D5a). |
| **D6** | May an export read frames that were kept?    | (a) never: an export draws every frame · (b) by a switch a person turns on, off by default: an export reads frames kept under an export's own name, checked (Premiere's "Use Previews") · (c) always, when the name matches                 | **(a) for what the engine draws, (b) later if exports that change little prove slow; a page's frames under an export's name are read, as a picture sequence** ([§3.4](#frames)), agreed 2026-12-22. Quality is in every name either way ([§3.5](#quality)).                                                  |
| **D7** | Should waiting work age into a higher class? | (a) no; the reserve and the ration keep it moving · (b) yes                                                                                                                                                                                 | **(a)**. Ageing lets a bake overtake a scrub; the model shows (a) is enough for `asked`. `later` may wait for ever by design.                                                                                                                                                                                |

D1–D7 are open until a person settles them; "direction agreed" records what was said on the audit, not a final
decision, and this document stays proposed. Why each recommendation is what it is, against what others do, is
[§11](#practice).

## 7. Acceptance

Figures to hold on the fixtures of #2378 (mixed: footage, a page, steady layers; 1800 frames) and the loads of
#2379. Those marked † have no baseline yet (#2103 has BEAR-PC baselines for single mechanisms only); the figure is
a target to confirm at first measurement, not a result.

|     | Measure                                                                                         | Target                                                         |
| --- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| A1  | Frames acknowledged on disk after one play-through and a rest, mixed fixture                    | 1800 / 1800 (PR #2386 reports 1740 / 1740 with pages excluded) |
| A2  | Hits from disk after close and reopen                                                           | ≥ 1799 / 1800                                                  |
| A3  | Writes of a frame that is not exact (`/baked/engine/`)                                          | 0, with the control: a page held back must produce 0           |
| A4  | Frames shown as exact whose page is from another generation, over the real-stage monkey of §8.4 | 0                                                              |
| A5  | Sum said in `<home>/memory/` at every sample, export beside preview beside a proxy job          | ≤ budget + reserve + one ration                                |
| A6  | Time from a process's death to its entry gone                                                   | ≤ 5 s †                                                        |
| A7  | Time for a paused window to give back after the budget falls                                    | ≤ 2 s †                                                        |
| A8  | Scrub: time to the frame under the hand, p95, with a bake running                               | no worse than with none, within 10 % †                         |
| A9  | Export beside a paused preview: frames per second against export alone                          | ≥ 90 % †                                                       |
| A10 | Cache folders' total against the device total, after an hour of mixed use                       | never above; free disk never below the floor                   |
| A11 | Web: a person's unsynced media removed for room                                                 | 0                                                              |

## 8. Checking it

### 8.1 What the existing models cover, and do not

| Model                                                                                                                     | Covers                                             | Does not                                                             |
| ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------- |
| `formal/play-ledger`                                                                                                      | one process, two classes, a frame cache giving way | several processes; says outright it does not bound use by the budget |
| `formal/frame-disk` (`FrameDisk`, `FrameWrite` with `FalseAck`, `ViewRemoval`)                                            | one writer, a false acknowledgement                | damage found on read; pages; an edit under the write                 |
| `formal/bake-cache` (`LateLabel`, `Incomplete`)                                                                           | the web baker's label and an incomplete frame      | the native stage; the disk; generations of pages                     |
| `formal/page-cache` (six modules)                                                                                         | the page frame store                               | its join with whole frames                                           |
| `formal/play-clock`, `cache-strip`, `frame-plan`, `gpu-slots`, `stage`, `engine-session`, `clip-stills`, `display-target` | each its own mechanism                             | anything across two of them                                          |
| `formal/export`, `formal/media`                                                                                           | readback order, sound; never a proxy in an export  | an export beside a preview                                           |
| `formal/opfs`                                                                                                             | the project mirror in one tab                      | the frame caches in it, quota                                        |
| `formal/ledger`                                                                                                           | the Hub's chunk ledger                             | memory (the name misleads)                                           |
| PR #2386 `FrameWindow`, `PausedRead`; PR #2358 `DeviceMemory`, `Shared`, `Pages`                                          | the window; claims                                 | not merged; see §2.3 and §3.2                                        |

Nobody modelled: the memory files across processes with classes, a dead holder, pages and whole frames and the disk
together across an edit, an export beside a preview. `formal/frame-supply` is those, and only those; it repeats no
existing model's detail (one frame, one page, the store as one cell).

Still not modelled, anywhere: the disk total across caches and projects (FR18.6), more than one hardware decoder
place, cores, the layer cache's rank inside `later`, two processes writing one cache folder, video memory.

### 8.2 The three models

Run: `pnpm verify:frame-supply` (`node formal/frame-supply/check.mjs`), TLC from `tla2tools` 1.7.4, Java 21,
`-Xmx1g`, two workers' worth of cores, 2026-12-22, Windows 11. All nineteen configurations gave what was expected.

**`FrameSupply`**: one frame with one page, `MaxGen = 2` (two edits), one crash, one damaged file, one lost write.
Safety `TypeOK`, `ShownHonest`, `CacheSound`, `DiskSound`, `ExportExact`; the step property `AckIsReal`; liveness
`Settles` (left alone, the screen comes to the exact frame of the current generation) under weak fairness of the
page's answer and the draw.

| Configuration    | Switch off         | Result                     | States  |
| ---------------- | ------------------ | -------------------------- | ------- |
| `FrameSupply`    | none               | no error                   | 266,373 |
| `UntaggedPage`   | `Tagged`           | `ShownHonest` violated     | 72      |
| `DroppedQuietly` | `Reask`            | temporal property violated | 4,983   |
| `PartKept`       | `Whole`            | `CacheSound` violated      | 3       |
| `KeyAtEnd`       | `KeyAtStart`       | `CacheSound` violated      | 195     |
| `AnyAnswer`      | `Receipt`          | `AckIsReal` violated       | 4,449   |
| `Unchecked`      | `Verify`           | `CacheSound` violated      | 1,371   |
| `InPlace`        | `Verify`, `Atomic` | `CacheSound` violated      | 401     |
| `PreviewFrame`   | `ExportOwn`        | `ExportExact` violated     | 192     |

**`Lending`**: four processes (a window `now` of 1 unit, two jobs `asked` of 2, a bake `later` of 1), `Budget = 3`,
`Reserve = 1`, one crash. Safety `TypeOK`, `NoOverLend`, `Told`, `IdleClean`; liveness `DeadForgotten`,
`NowServed`, `AskedSettled`.

| Configuration  | Switch off | Result                     | States |
| -------------- | ---------- | -------------------------- | ------ |
| `Lending`      | none       | no error                   | 14,030 |
| `ReadThenTake` | `Announce` | `NoOverLend` violated      | 32     |
| `UnsaidFirst`  | `Honest`   | `Told` violated            | 3      |
| `NoSweep`      | `Sweep`    | temporal property violated | 11,840 |
| `NoGiveBack`   | `GiveBack` | temporal property violated | 8,479  |
| `NoCourtesy`   | `Courtesy` | temporal property violated | 5,957  |

**`Quality`**: one frame of one generation at three qualities (a preview's lower resolution, a preview at the
composition's size, an export's), three changes of resolution. Safety only: `TypeOK`, `ShownSharp`, `KeptSound`,
`ExportSharp`.

| Configuration | Switch off | Result                 | States |
| ------------- | ---------- | ---------------------- | ------ |
| `Quality`     | none       | no error               | 62     |
| `Unkeyed`     | `Keyed`    | `ExportSharp` violated | 10     |
| `StandInKept` | `Marked`   | `KeptSound` violated   | 11     |
| `BothWays`    | `OneWay`   | `ExportSharp` violated | 10     |

What the figures do and do not say:

- The count for a configuration that breaks a liveness property changed between two runs of the same files
  (`DroppedQuietly` 18,405 then 4,983; `NoSweep` 1,249 then 11,840): it is how far TLC had got when it looked. The
  verdicts did not change.
- `Quality` is tiny on purpose: it has no generations, no disk and no pressure, which `FrameSupply` has; it says
  only that the name must carry the quality. It has no liveness: that the sharp frame replaces a stand-in is
  `Settles` in the monkey, not here.

- States for a failing configuration are those reached before the first violation, not the size of the space.
- TLC reports "temporal properties were violated" without naming which; the one intended is `DeadForgotten` for
  `NoSweep` and `AskedSettled` for the other two. That was not separated by running each property alone.
- **Abstractions.** A frame is one cell and a picture is the name of what it shows, so "wrong picture" means "of
  another generation or page", not a wrong pixel. Memory is in whole units. Reading the others' entries is one
  atomic step (PR #2358's models are the ones that open that step up). Time is absent: "within seconds" is a
  liveness property here and a measurement in §7. Fairness is assumed for answers and draws; a page that never
  answers is F7 and outside the model. The bounds are small: nothing is shown for three generations, two crashes or
  five processes.
- `later` is not promised service, and no property says it is.

### 8.3 The monkey, at the level of the model

<a id="monkey"></a>

`test/frame-supply-monkey.test.ts` over `test/monkey/frame-supply.ts`, in the fast list. No GPU, no window, no
files. Replay: `SEED=2401 STEPS=400 node scripts/tests.ts fast test/frame-supply-monkey.test.ts`.

**What it walks.** A reference machine of this design, **not the product**: a composition of four frames with a
page, two compositions, an undo history, a playhead, a memory tier, three writes on their way at most, a disk of
six frames, an account with classes, a preview process and an export process. It has what the TLA+ models leave
out: several frames, an undo back to a frame already kept, a disk budget, pressure inside the same walk as the
frames.

**Steps** (27), each mapped to the model's actions in the file's `ACTIONS` table: `play`, `pause`, `tick`, `seek`,
`draw` (`DrawWhole`, `DrawPart`, `ShowKept`); `edit`, `undo`, `switch`, `replace`, `tune` (`Edit`); `res` (Quality `Switch`); `answer`
(`PageAnswer`); `bake`, `baked`, `stop` (`BakeStart`, `BakeEnd`, `BakeStop`); `write`, `io`, `stored`, `full`
(`WriteStart`, `WriteLand`, `WriteLost`, `WriteAnswer`); `rot`, `read` (`Rot`, `Read`); `short` (`GiveWay`,
Lending `Yield`); `export`, `frame`, `cancel` (`ExportStart`, `ExportFrame`, Lending `Claim`, `Confirm`,
`OnRation`, `Release`); `crash`, `killed` (`Crash`, Lending `Crash`, `Forget`). Slow I/O is `write` with `io` and
`stored` arriving any number of steps later; a late answer is `answer` after any `edit`.

**Rules checked after every step**: `ShownHonest`, `ShownSharp` (a frame called exact is at the picked quality, or an export's at full size), `CacheSound`, `DiskSound`, `ExportExact`, `AckIsReal` (as the
models have them), `Told` (every frame kept and every export has a holding), `DeadHolding` (none belongs to a
process that is gone), `LaterGivesWay` (over the budget only if nothing for `later` is left), `Bounded` (writes on
their way and the disk within their limits); and at the end of the walk `Settles`.

**Shrinking.** A failing walk is cut down by taking out runs of steps, long runs first, until none can go while
the same rule still breaks. Every step is legal in every state (one that cannot happen does nothing), so any
sub-walk is a walk. The repo had no shrinker before; this one is local to the file.

**Negative controls.** Each of the design's twelve guards is turned off in turn; the monkey must find the rule that
guard is for within 2,000 walks of 150 steps, the shrunk walk must still break it, must be at most 20 steps, and
must not break the design with every guard on.

**Run** (2026-12-22, Node 26.14, Windows 11): 14 tests pass with the default seed, and with seeds 1, 5, 6, 42, 77,
999, 2026, 31337, 123456, and with `SEED=7 STEPS=5000`. A separate soak of 5,000 walks of 300 steps broke nothing.
Shortest walks found for a guard turned off: `tagged`: `tick, tune`; `keyAtStart`: `bake, replace, baked`;
`sweep`: `export, killed`; `said`: `short, export`; `giveBack`: `draw, answer, draw, write, short`; `verify`:
`tick, answer, draw, write, io, crash, rot, read`; `receipt`: about a dozen steps (a write lands, the process dies before
the answer, the frame is drawn and written again, the second write is lost and still counted).

**What it found in this design while being written**: under pressure, writes on their way were `later` holdings
that nothing gave back, so `LaterGivesWay` broke in six steps. The design now drops them (§2.3, §3.1); the models
do not have that case (one write, no budget on it).

**What it does not say**: anything about the product. The machine is the design. Its use for the product is as the
reference the real-stage monkey below compares against.

### 8.4 The monkey on the real stage: specification, **not run**

Needs CEF, a GPU and a window (native) or a browser (web); nothing of it was built or run here, by the task's
bounds.

- **Harness**: the dev control seam the stage tests already use; one composition from the #2378 mixed fixture cut
  to 60 frames; a counter page that draws its own frame number and generation as pixels, so a wrong picture is read
  from the frame, not inferred.
- **Steps**: those of §8.3, driven for real: seek, play, pause, edit and undo through operations, switch
  composition, replace a media file on disk, tune the page; start, cancel and finish an export; lower and raise the
  cap; fill the cache disk to the floor with a quota'd folder; delay the page process's answers and the store's
  (a proxy in front of each); truncate or flip a byte in a random cache file; kill the page process, `moga-gpu`,
  and the window; close and reopen.
- **Rules**: after each step read the screen (the counter's pixels), the cache bar, the cache folders and
  `<home>/memory/`, and compare with the reference machine fed the same steps: every frame reported exact shows
  this generation; every file under a real name passes its check or is never used; no entry of a dead pid after
  the time of A6; the sum said within A5; nothing in `/baked/engine/` for a frame whose page was held back.
- **Replay**: seed and steps on the first line as everywhere; on failure the shrunk walk and a recording.
- **Web**: the same walk in a browser with no server, where F3 and F4 are expected to fail it today.
- **Reach**: by its cost it belongs with the scenes that run before a push, not in the fast list.

## 9. From requirement to check

<a id="trace"></a>

| Requirement                 | Parameter | Rule                                     | Model                                                                           | Monkey                                                               | Gap                                                                                              |
| --------------------------- | --------- | ---------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| FR18.1 budgets              | DP18.1    | every account has one figure             | —                                                                               | `short` sets it                                                      | **no model**; video memory figure undecided (D2)                                                 |
| FR18.2 classes              | DP18.2    | strict between classes                   | `Lending` ranks                                                                 | `LaterGivesWay`                                                      | `ahead` and `upkeep` are not in the model (three classes of five)                                |
| FR18.3 never over-lent      | DP18.3    | `NoOverLend`, `Told`                     | `Lending`; `ReadThenTake`, `UnsaidFirst`                                        | `Told`; guard `said`                                                 | bound is on what is said, not measured (F9)                                                      |
| FR18.4 giving back          | DP18.4    | `AskedSettled`, `NowServed`              | `Lending`; `NoGiveBack`, `NoCourtesy`                                           | `LaterGivesWay`; guard `giveBack`                                    | the idle tick's timing is a measurement (A7)                                                     |
| FR18.5 after a death        | DP18.5    | `DeadForgotten`, `IdleClean`             | `Lending`; `NoSweep`                                                            | `DeadHolding`; guard `sweep`                                         | half-written files: monkey only (`atomic`)                                                       |
| FR18.6 disk total           | DP18.6    | total ≤ budget; in-use spared            | —                                                                               | `Bounded` (one disk, six frames)                                     | **no model**, no cross-project design yet (#2380)                                                |
| FR18.7 pressure said        | DP18.7    | a refusal carries a reason               | —                                                                               | —                                                                    | **nothing checks it**; a product test when built                                                 |
| FR2.1 the frame first       | DP2.1     | `NowServed`; `Settles`                   | `Lending`, `FrameSupply`                                                        | `Settles`                                                            | no wait on the drawing thread (F17) is checked by nothing                                        |
| FR2.2 never an old picture  | DP2.2     | `ShownHonest`                            | `FrameSupply`; `UntaggedPage`, `DroppedQuietly`                                 | `ShownHonest`, `Settles`; guards `tagged`, `reask`                   | —                                                                                                |
| FR2.3 reuse                 | DP2.3     | `CacheSound`                             | `FrameSupply`; `PartKept`, `KeyAtEnd`                                           | `CacheSound`; guards `whole`, `keyAtStart`; undo finds the old frame | layer cache not modelled                                                                         |
| FR2.4 ready ahead           | DP2.4     | the window                               | PR #2386 `FrameWindow`, `PausedRead` (not merged)                               | `play`, `tick`, `read` walk it; no rule of its own                   | **no rule here** that the window is filled; A1, A8 measure it                                    |
| FR2.5 baking                | DP2.5     | `CacheSound` across an edit              | `FrameSupply` `Bake*`; `formal/bake-cache`                                      | `bake`, `baked`, `stop`                                              | that a bake eventually finishes is promised to nobody (`later`)                                  |
| FR2.6 across close and open | DP2.6     | `DiskSound`, `AckIsReal`                 | `FrameSupply`; `AnyAnswer`, `Unchecked`, `InPlace`; `formal/frame-disk`         | `DiskSound`, `AckIsReal`; guards `receipt`, `verify`, `atomic`       | —                                                                                                |
| FR4.3 exact footage         | DP4.3     | `ExportExact`, `ExportSharp`             | `FrameSupply`; `PreviewFrame`; `Quality`; `BothWays`, `Unkeyed`; `formal/media` | `ExportExact`; guards `exportOwn`, `quality`                         | —                                                                                                |
| FR2.3 at the picked quality | DP2.3     | `ShownSharp`, `KeptSound`                | `Quality`; `Unkeyed`, `StandInKept`                                             | `ShownSharp`; guard `quality`; `res`                                 | motion blur level and proxy use are in neither: quality is one value there                       |
| FR2.3 pages kept            | DP2.3     | a page's frames are the same drawn twice | —                                                                               | —                                                                    | **no model, no monkey**: the sampled `html/unexact` check of §3.6 is the check, and is not built |

## 10. Getting there

Each step leaves the product working. The first is other people's work in progress and is listed only because the
rest stands on it; nothing here changes its scope.

| Step | What                                                                                                                                                                                                                                                                   | Closes                  | Issues and pull requests                                            |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------- |
| 0    | The window, read epoch and write generation (native, no pages); claims for the memory files                                                                                                                                                                            | F16 in part; F5 in part | PR #2386, PR #2358 (both drafts, not merged); #2378, #2102          |
| 1    | **Tags** on page asks and answers, a limit and retries on an ask; "exact" worked out once and carried                                                                                                                                                                  | F2, F7                  | #2385                                                               |
| 2    | **Whole**: frames with pages kept and filled when exact (native), pages kept by default under the rule of §3.6; the web baker refuses a frame not exact and keeps the key from the start                                                                               | F1, F4, F6, F24         | #2385, #2378 (A1–A3)                                                |
| 2a   | **Quality**: who drew a frame in the whole frame's name; the picked resolution reaching the engine, with stand-ins                                                                                                                                                     | F15, F23                | #2385                                                               |
| 3    | **Receipt** on the web: the relay carries method and body; a write counts on a receipt                                                                                                                                                                                 | F3, F19                 | #2378                                                               |
| 4    | **Members and counting**: every process has an entry, one counting rule, removal on exit, "cannot tell" is not alive                                                                                                                                                   | F5                      | #2102                                                               |
| 5    | **Giving back**: the idle tick and the system's signal; the unsaid holdings charged or bounded; bakes through the background queue with a class, paused for an export                                                                                                  | F8, F9, F13             | #2379 (A5–A9)                                                       |
| 6    | **Disk**: one pruner and one total for all of MOGA (§2.5: first a list of the projects' cache folders, then one folder), last use kept on a hit, the floor raised, half-written files swept, the page renderer's version in a page frame's name; browser storage order | F11, F12, F14           | #2380, #2105 (done for one project)                                 |
| 7    | **Video memory and decoders**: per D2; places on macOS, admission for libav and NVDEC; cores in the entry                                                                                                                                                              | F10, F18                | #2104, #2389 (capture by capability sits beside this, not under it) |
| 8    | **The record**: FR18, FR2.1–2.6, FR4.3 into `design/axioms.json`, files moved, `resources.md` and the documents of F21 brought up to date; `Layers` named in the classes                                                                                               | F21                     | #2100, #2091, #2094                                                 |

Steps 1–3 are the ones that stop a wrong picture and come first. 4 and 5 make the account true. 6–8 can go in any
order.

## 11. Practice elsewhere

<a id="practice"></a>

What the recommendations above are measured against. Two kinds of source, kept apart:

- **Read in source** (2026-12-22, shallow clones, nothing built or run): EffectCraft `cbcdb65` and FilmCraft
  `323d345` (`github.com/storytold`), the two open editors closest to MOGA (Rust, wgpu). File names are theirs.
- **Read in documentation**: the vendors' own pages. Adobe's pages refuse automated readers and were read from
  archive snapshots of 2026; Resolve from its version 20 manual. "Not documented" means no primary source was found,
  not that the product lacks it.

Neither is a measurement, and none of it was tried on MOGA. Where the products disagree, that is said.

### 11.1 Disk caches across projects

<a id="practice-disk"></a>

| Product                                      | Where                                                                                                       | Limit                                                                                             | What goes first                                                        | When                                                                                                                   |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| After Effects                                | one folder for all projects; frames from one project are reused by another that needs the same              | 10 % of the volume, at most 100 GB; warns below 10 GB free above it                               | not documented                                                         | a frame is stored only if reading it is faster than drawing it; Empty Disk Cache                                       |
| Premiere Pro (media cache)                   | one folder, a database shared by Adobe's video apps                                                         | **no deletion by default**; options: older than 90 days, or over 10 % of the volume, oldest first | oldest                                                                 | ten minutes after launch, then weekly                                                                                  |
| DaVinci Resolve                              | per project, a hidden folder on the first media volume                                                      | none found                                                                                        | —                                                                      | by hand: all, unused, selected                                                                                         |
| Final Cut Pro                                | inside the library (or a folder set per library)                                                            | none                                                                                              | —                                                                      | by hand: unused or all generated files                                                                                 |
| Nuke                                         | one folder                                                                                                  | 10 GB by default                                                                                  | least recently used                                                    | when full                                                                                                              |
| EffectCraft                                  | one folder in the system's cache place, `v1/<kind>/<2 hex>/<32 hex>`                                        | 20 GB; and 5 % of the disk (2–10 GB) always left free                                             | least recently used, down to 90 %; a hit sets the file's time          | on every write, and on each reading of free space; written by a background thread whose full queue **drops** the write |
| FilmCraft                                    | previews beside the project, no limit; a small shared folder with Premiere's three options, default "never" | —                                                                                                 | oldest written (a read does not count)                                 | at start and when the setting changes                                                                                  |
| Bazel, ccache, sccache                       | one folder                                                                                                  | bytes (Bazel also age; both off by default)                                                       | least recently used by modified time, set on a hit                     | Bazel: after five idle minutes, under a lock, builds not blocked                                                       |
| Cargo                                        | one folder                                                                                                  | age since last use                                                                                | its own database of last use                                           | once a day; skipped if the lock is taken                                                                               |
| Docker BuildKit                              | one store                                                                                                   | a reserve, a most-used (60 % or 100 GB) and a least-free (20 GB)                                  | tiers: stale first, then unshared, then anything                       | sweeps                                                                                                                 |
| Chromium, Firefox, Safari (a site's storage) | per origin                                                                                                  | a share of the **total** disk                                                                     | the least recently used origin, **whole**; never one marked persistent | when the device is short                                                                                               |

Common to nearly all: one place, one figure in bytes taken from the volume, least recently used with the cache
keeping its own record of use, cleaning off the interactive path, entries visible only when whole, a command to
empty it, and the plain statement that everything in it can be made again. **Genuinely split**: whether to clean
automatically at all (Resolve, Final Cut Pro and Premiere's default do not) and whether the cache lives with the
project. §2.5 takes the side of automatic and of one folder, and says why.

Gaps in the two open editors that §2.5 does not repeat: neither accounts for a second running process (each keeps
its own index; one FilmCraft instance can delete another's unsaved previews); FilmCraft's preview temp name is
shared between processes.

Sources: [After Effects memory and storage](https://helpx.adobe.com/after-effects/using/memory-storage1.html) ·
[Premiere media cache](https://helpx.adobe.com/premiere/desktop/troubleshooting/media-issues/automatically-manage-your-media-cache-files.html) ·
[Resolve 20 manual](https://documents.blackmagicdesign.com/UserManuals/DaVinci_Resolve_20_Reference_Manual.pdf) pp. 145, 199–205 ·
[Final Cut Pro render files](https://support.apple.com/guide/final-cut-pro/manage-render-files-ver68a8c250/mac) ·
[Nuke cache directory](https://learn.foundry.com/nuke/content/getting_started/managing_scripts/cache_directory.html) ·
[Bazel disk cache](https://bazel.build/remote/caching) ·
[ccache manual](https://ccache.dev/manual/latest.html) ·
[Cargo cache cleaning](https://blog.rust-lang.org/2023/12/11/cargo-cache-cleaning/) ·
[BuildKit garbage collection](https://docs.docker.com/build/cache/garbage-collection/) ·
[storage quotas and eviction, MDN](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) ·
[persistent storage, web.dev](https://web.dev/articles/persistent-storage) ·
[Apple file system overview](https://developer.apple.com/library/archive/documentation/FileManagement/Conceptual/FileSystemProgrammingGuide/FileSystemOverview/FileSystemOverview.html) ·
EffectCraft `crates/render/src/disk_cache.rs` · FilmCraft `crates/engine/src/previews.rs`,
`crates/engine/src/settings/media_cache.rs`.

### 11.2 Frame caches

<a id="practice-frames"></a>

|                                  | After Effects                                                                                                  | EffectCraft                                                                                                    | FilmCraft                                                              | This design                                              |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------- |
| Name of a kept frame             | a hash of every input needed to make it, "not a hash of the pixels"                                            | what the composition is, frame, **scale**, view, **a hash of every render option** (draft, motion blur, proxy) | a count that rises with every edit, plus **draft**                     | content key, with quality (§3.5)                         |
| After an undo                    | found again                                                                                                    | found again (it holds 64 earlier states)                                                                       | **not** found: the count moved on                                      | found again                                              |
| A late result for an older state | —                                                                                                              | kept, under its own name; the viewer never steps back                                                          | kept under its old name; cancelled or still-loading work is never kept | kept under its own name; never shown as current (rule 1) |
| An incomplete frame              | only finished values can be taken from the compute cache                                                       | **enters memory**; refused only by the layer cache and the disk                                                | not kept while media is loading                                        | never kept anywhere (rule 2)                             |
| What goes first from memory      | the oldest                                                                                                     | other panes, **another scale than the one on screen**, then what the playhead reaches last                     | least recently used, sparing the frames around the playhead            | §3.5, rule 5                                             |
| Filling when idle                | after 8 s                                                                                                      | —                                                                                                              | **never by itself**; a person asks                                     | after `QUIET_MS`, from the playhead outward              |
| Export                           | — (Premiere: reads preview files only with "Use Previews" on, and only when their format matches the export's) | draws its own, with caches of its own                                                                          | draws its own, never a preview, never a proxy                          | draws its own (§3.4); a switch later                     |

**What a final render may read.** Products draw one line, and it is not "cache or no cache":

|                                                                                                                                                                      | Read by the final render                                                       | By default                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| A preview's cache (After Effects' disk cache, Premiere's preview files, Resolve's render cache)                                                                      | only by a switch: Premiere "Use Previews", Resolve "Use Render Cached Images"  | **off**                                                                                                     |
| An intermediate a person had made at final quality (After Effects: a composition pre-rendered and set as its proxy; Nuke: a pre-composite written out and read back) | yes, as footage; After Effects chooses with "Proxy Use: Use Comp Proxies Only" | After Effects' best-settings template uses none; in pipelines built on pre-composites it is the normal path |

A kept page frame under an export's name is the second kind (§3.4). What goes wrong with the second kind
elsewhere is a stale intermediate left in place after its source changed, which a person must remember to remove;
a name made of the inputs removes that by construction, which is why rule 2 of §3.4 is the one that matters.
These two rows are from third-party guides and forum answers quoting the products, not from the vendors' own
pages, which were not reached.

FilmCraft's 1.5 × frame time (`REALTIME_BUDGET`) only colours its render bar from an estimate; it bakes nothing by
it, so `gpu-engine.md` item 12.2 ("bake past k × the frame time (FilmCraft uses k = 1.5)") reads more into it than
the source has.

Sources: [After Effects compute cache](https://ae-plugins.docsforadobe.dev/effect-details/compute-cache-api/) ·
[After Effects memory and storage](https://helpx.adobe.com/after-effects/using/memory-storage1.html) ·
[Premiere, use preview files when rendering](https://helpx.adobe.com/premiere/desktop/render-and-export/render-sequences-for-playback/use-preview-files-when-rendering.html) (its conditions are from Adobe's forum, not the page) ·
[Resolve's deliver settings, a guide](https://www.premiumbeat.com/blog/basic-to-advanced-resolves-deliver-window-demystified/) ·
[After Effects pre-rendering and proxies, a guide](https://www.provideocoalition.com/cmg_hidden_gems_chapter_44_prerendering_and_proxies/) ·
EffectCraft `crates/ui-egui/src/frames.rs` (193–241, 419–450, 2384–2480), `crates/effects/src/lib.rs` (1352–1417) ·
FilmCraft `crates/ui-egui/src/frames.rs` (60–78, 549–573, 1531–1566), `crates/render/src/preview.rs`.

### 11.3 Video memory

<a id="practice-gpu"></a>

Every platform gives one process a figure that moves, and puts the shedding on the app: Direct3D's budget per
process ("if CurrentUsage is greater than Budget, the application may incur stuttering"), with an event when it
changes and the advice to destroy unused objects about once a frame; Vulkan's `heapBudget` for "the current
process", to be read every frame or every few seconds; Metal's recommended working set, with no event. The system
arbitrates between processes; none offers an account across them. No editor surveyed shows a person a video memory
limit. EffectCraft caps itself (3 GiB on a discrete card, at most three quarters of it; 2 GiB integrated), halves
on an out-of-memory error and grows back 64 MiB every 30 s; FilmCraft has no figure at all and found "42 live
hardware sessions, 6.5 GB" before it capped decoders at four. That is D2 (b).

Sources: [DXGI budget](https://learn.microsoft.com/en-us/windows/win32/api/dxgi1_4/ns-dxgi1_4-dxgi_query_video_memory_info) ·
[Direct3D 12 residency](https://learn.microsoft.com/en-us/windows/win32/direct3d12/residency) ·
[VK_EXT_memory_budget](https://github.com/KhronosGroup/Vulkan-Docs/blob/main/appendices/VK_EXT_memory_budget.adoc) ·
[Metal recommended working set](https://developer.apple.com/documentation/metal/mtldevice/recommendedmaxworkingsetsize) ·
EffectCraft `crates/gpu/src/memcap.rs` · FilmCraft `crates/codecs/src/gop.rs` (347–412).

### 11.4 Memory across processes

<a id="practice-memory"></a>

Three ways are in use, and D1 is a choice among them:

| Way                       | Who                                                                                                                                                                                    | How                                                                                                                                                      |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A broker**              | Adobe's video apps                                                                                                                                                                     | each registers its least, its most, what it holds now and a priority (low, normal, highest for the app in front); the balancer moves memory between them |
| **Pressure only**         | Chromium                                                                                                                                                                               | no account; each part frees what is cheap on "moderate" and everything on "critical"                                                                     |
| **A fixed share per app** | Resolve (75 % of memory), Nuke (a percentage), After Effects' "reserved for other applications", EffectCraft (80 % of memory less 6 GB kept for others, halved when the system is low) | one process, one figure                                                                                                                                  |

**A file per process, read by all, has no documented precedent.** It is the broker without the process: what a
member writes should be what Adobe's members register (least, most, now, priority), which is one field more than
today's entry (the least it can run on). And whichever is chosen, the backstop both open editors and Chromium use
belongs in it: **a process also measures itself** (EffectCraft reads its own footprint every 250 ms and trims at
95 %), which is the one thing that catches what is in no account (F9), and listens to the system (§5).

Sources: [After Effects memory and storage](https://helpx.adobe.com/after-effects/using/memory-storage1.html) ·
[Chromium memory pressure listener](https://github.com/chromium/chromium/blob/130.0.6723.0/base/memory/memory_pressure_listener.h) ·
[Windows memory resource notification](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-creatememoryresourcenotification) ·
[macOS memory pressure source](https://developer.apple.com/documentation/dispatch/dispatch_source_type_memorypressure) ·
[Linux pressure stall information](https://docs.kernel.org/accounting/psi.html) ·
EffectCraft `crates/render/src/memory.rs`.
