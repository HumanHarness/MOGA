# Frame supply: one account, one path for a frame

Date: 2026-12-22 · Status: **proposed**. Nothing here is built by this document; what exists today, and where it
falls short, is in [the audit](frame-supply-audit.md). The classes and the accounts of
[resources.md](resources.md) are accepted and are not changed, only completed. Parent: #2100.

This is the whole mechanism in one place: who lends memory, video memory, cores, the hardware decoder, disk and
browser storage; and every step a frame takes from decode to the screen, the caches and an export. It is written so
that someone who was not there can build from it. Each requirement leads to a design parameter, a rule that must
hold, a model that checks the rule and a monkey that walks it ([the table](#trace)); where one of those is missing
it says so.

## 1. Axiomatic design

<a id="axioms"></a>

### 1.1 Need, constraints

`design/axioms.json` gives the need ("Make motion graphics easy to adjust: agents do most of the work, people steer
and approve") and C1–C4. Two needs behind this document follow from it:

- **CN-a** A person scrubs, plays and edits without waiting, while an export, a bake and an agent work beside them.
- **CN-b** What a person sees and what an export writes is always the document as it is now, never an older one.

Constraints, besides C1 (no display, no GPU needed) and C2 (the same input gives the same frames):

|     | Constraint                                                                                                                | Follows from                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| RC1 | The device is shared with programs MOGA does not own; a budget is a share, never the machine                              | `ops/memory.ts` (cap, or half)                                                    |
| RC2 | Several MOGA processes run at once and any of them may die without a word                                                 | native window, `moga-gpu`, the page process, Node jobs                            |
| RC3 | Nobody installs, starts or looks after a process; when one that others share is lost they go on working and bring it back | no service to install; the broker of [§2.3a](#broker) starts and leaves by itself |
| RC4 | The web trial has no process of its own, one tab's storage, and a quota it does not set                                   | FR9                                                                               |
| RC5 | A cache is never the only copy of anything                                                                                | a person's work outlives every cache                                              |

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

|        | Requirement                                                                 | Design parameter                                                                                                                               | Process variable (where it is, or will be)                                                                          |
| ------ | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| FR18.1 | Know how much of each resource this device can lend.                        | DP18.1 **Budgets**: one figure per account, from the device and a person's setting.                                                            | `ops/memory.ts`, `ops/cores.ts` `keptCores`, `ops/disk-budget.ts` `cacheTotal`; video memory: [§2.6](#video-memory) |
| FR18.2 | Rank all work by how soon a person needs its result.                        | DP18.2 **Priority classes**: `now`, `ahead`, `asked`, `later`, `upkeep`.                                                                       | `resources.md#classes`; the `// sched:` notes                                                                       |
| FR18.3 | Lend no more than there is, across everything running.                      | DP18.3 **The ledger**: one broker lends ([§2.3a](#broker)); say, read, then hold in files until then.                                          | the broker (new, #2102); `<home>/memory/<pid>.json`; PR #2358's claims                                              |
| FR18.4 | Give room to more pressing work when it asks.                               | DP18.4 **Giving back**: `later` and `upkeep` yield; a tick while idle.                                                                         | `give_way`, `askBack`; the idle tick is new                                                                         |
| FR18.5 | Get back what a part that died was holding.                                 | DP18.5 **The sweep**: a closed connection returns a holding; a dead holder's file is dropped by whoever reads it.                              | the broker; `ops/memory-ledger.ts`; `sweepFolder` for `*.part`                                                      |
| FR18.6 | Keep what is stored for reuse within a total a person can see and set.      | DP18.6 **One disk total** with a keep order and a floor.                                                                                       | `ops/disk-budget.ts`; across projects: #2380                                                                        |
| FR18.7 | Tell a person when work is slowed or refused for want of room.              | DP18.7 **Pressure, said**: an error with a reason and the cache bar.                                                                           | `media/memory` (PR #2358), cache bar                                                                                |
| FR18.8 | Give a person the project they are looking at before the ones they are not. | DP18.8 **Window state**: what a stage may hold follows whether its window is shown, has the focus, is minimised or is gone ([§2.7](#windows)). | the stage and the app's ledger (new); `studio/windows.ts`                                                           |

Design matrix (X: the requirement needs that parameter):

|        | DP18.1 | DP18.2 | DP18.3 | DP18.4 | DP18.5 | DP18.6 | DP18.7 | DP18.8 |
| ------ | :----: | :----: | :----: | :----: | :----: | :----: | :----: | :----: |
| FR18.1 |   X    |        |        |        |        |        |        |        |
| FR18.2 |        |   X    |        |        |        |        |        |        |
| FR18.3 |   X    |   X    |   X    |        |        |        |        |        |
| FR18.4 |        |   X    |   X    |   X    |        |        |        |        |
| FR18.5 |        |        |   X    |        |   X    |        |        |        |
| FR18.6 |   X    |   X    |        |        |   X    |   X    |        |        |
| FR18.7 |        |        |   X    |   X    |        |   X    |   X    |        |
| FR18.8 |        |   X    |        |   X    |        |        |        |   X    |

Lower-triangular: **decoupled**. Build in this order; a budget or a class can change without touching the ledger's
protocol. Today it is **coupled** in one place: the size of what `later` may hold is worked out separately in the
frame cache, the layer cache and the Node pool ("used minus what is below `later`" is written three times, the
seven-eighths limit twice), so changing the rule of FR18.4 means changing three budgets. Resolved by DP18.4 owning
that sum and the caches asking it.

The broker changes no row of the matrix: it is DP18.3 and DP18.5 done in one place, the shared serve ([§2.3a](#broker)),
where files did them, and DP18.4's ask to give back sent where it was read. DP18.1, DP18.2, DP18.6 and DP18.7 do not
know which of the two is in use, which is what lets PR #2358 land first and the broker replace the files behind it.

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

| Resource             | Who keeps the account                                                                                                                                        | Budget comes from                                        | Lent in                | Preempts                                                                         | Across processes                                                              | After a crash                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **Memory**           | each process's ledger (`engine/src/memory.rs`, `ops/memory-lease.ts`) under the device's: the broker ([§2.3a](#broker)); until it is built, `<home>/memory/` | the cap a person set, or half the machine, less `UI_GIB` | MiB, by class          | `later`, `upkeep` give back on ask and on the idle tick                          | ask and be lent (§2.3a); say, read, hold (§2.3) until then and with no broker | a closed connection returns it; entry of a dead pid dropped by any reader |
| **Video memory**     | the process that owns the device ([§2.6](#video-memory)); all of MOGA keeps to one limit ([here](#video-share))                                              | what the system reports for this process                 | MiB, by class          | whole frames, then layers                                                        | the system arbitrates; each process stays inside its own figure               | the system frees it                                                       |
| **Cores**            | `ops/cores.ts`                                                                                                                                               | `keptCores`: all but what the window keeps               | whole cores, `shareOf` | background threads are lowered (`cpu.rs`), not stopped                           | a `cores` figure in the same entry as memory                                  | with the entry                                                            |
| **Hardware decoder** | `places` in the engine                                                                                                                                       | 2 (`PLACES`), fewer if the adapter says so               | a place                | `now` takes a place from `ahead`; software decode is the way down                | per process today; the window keeps one                                       | the system frees it                                                       |
| **Decode turns**     | `Turns`                                                                                                                                                      | one decoder at a time per file                           | a turn, by `Due`       | urge before ask; a waiter can be cancelled                                       | none needed                                                                   | none needed                                                               |
| **Cache disk**       | `ops/disk-budget.ts` + `ops/cache-store.ts`                                                                                                                  | 15 % of the disk, 8–80 GiB, a floor of 256 MiB free      | bytes, per cache share | prune in `KEEP_ORDER`, never what was used in five minutes                       | one total for the device (#2380); a permit per folder                         | `*.part` older than the in-use time swept                                 |
| **Browser storage**  | the tab (RC4)                                                                                                                                                | `estimate()`, and whether `persist()` was granted        | bytes                  | caches first, synced media next, never what is not yet synced ([D4](#decisions)) | one tab owns a project's mirror (`formal/opfs`)                               | a file not whole fails its check and is dropped                           |

### 2.3 The memory account's protocol

<a id="account"></a>

This is the account kept in files: what is built, what PR #2358 makes sound, and what stays under the broker of
[§2.3a](#broker) for processes that cannot reach one or do not know it. Model: `formal/frame-supply/Lending.tla`. A
process that wants memory:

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
Against its head `e75f37753`: `ReadThenTake` is its `Race`, `UnsaidFirst` overlaps its `PerCall`, and `NoGiveBack`
overlaps its `Unheard` (in `Window`, added since). When #2358 lands those three go; the classes, the `now` reserve,
the dead holder and that two jobs of one class settle stay.

### 2.3a The broker

<a id="broker"></a>

D1, decided 2026-12-22: **in the long run one broker keeps the device's memory account**; the file per process of
§2.3 (PR #2358) is the way there and stays as the record a broker is rebuilt from. Decided 2026-12-23: **the broker
runs inside the shared `moga serve`, on a thread of its own** ([why](#broker-where)). Model:
`formal/frame-supply/Broker.tla`.

**What it is.** A module of the `moga` program (Node) that the shared serve ([shared-serve.md](./shared-serve.md#life))
runs on a worker thread, not a program or a process of its own, and not a system service: nobody installs it, starts
it or restarts it (RC3). It has its own lock, its own channel and its own messages, and shares no state with the rest
of the serve, which is a client like any other. It **only lends**: it draws nothing, decodes nothing,
opens no project. It keeps memory first; cores, decoder places and the disk sweep of §2.5 rule 6 (its "one sweeper
at a time") move to it later, each as its own step, and nothing in the protocol below is about memory alone.

**One at a time.** A broker holds a lock the system itself releases when the process ends (an exclusive lock on
`<home>/serve/broker.lock`), and only the holder listens: a
socket in the MOGA home, a named pipe on Windows. A process that cannot connect finds or starts the serve, and the
broker comes with it; of two started at once, one takes the lock and the other leaves at once (`TwoBrokers`). If the
thread ends while the serve lives, the serve lets the lock go and starts the thread again: to a client that is a
broker that died, and the next has a higher term. Each broker has a **term**, one more than the
last, kept in `broker.json` beside the lock, with where the broker listens, and written under the lock; `welcome` and
`lent` carry it.

**Who may speak.** Only the same user: the socket sits in the MOGA home with the home's rights, the pipe's rights
name the user alone. Nothing leaves the device, and nothing in a message is a path or a command.

**What is said.** Lines of JSON, one message a line.

| Message     | From   | Carries                                                                                                                                                 | Answer                                                                                     |
| ----------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `hello`     | client | the versions it speaks (lowest, highest), pid, when it started, its role, **the least it can run on, the most it will use, what it holds now by class** | the version chosen, the term, the budget; or `refused` with the versions the broker speaks |
| `ask`       | client | class, MiB, the least it takes, an id                                                                                                                   | `lent` (MiB, id, term), or `wait`, or `refused` with a reason (FR18.7)                     |
| `give back` | broker | MiB, the class it is wanted for                                                                                                                         | `back` (MiB) once it is freed                                                              |
| `back`      | client | MiB, class: returned unasked                                                                                                                            | none                                                                                       |
| `holds`     | client | what it holds by class and what it measures of itself, on a change and at least every few seconds                                                       | none                                                                                       |
| `bye`       | either | nothing: leaving in order                                                                                                                               | none                                                                                       |

These are the fields Adobe's members register ([practice](#practice-memory)): least, most, now, priority. The
priority is the class of §2.1, per holding, not one figure per program.

**Rules**, each a switch of the model:

1. **Asked back is lent again only once given** (`LendBeforeGiven`). `give back` takes nothing off the book; `back`
   does. A client that does not answer within the time a draw may take stays counted in full; others are asked as
   well, and it once more.
2. **A new broker lends nothing until it has heard** (`LendUnheard`): it reads `<home>/memory/` for who exists,
   waits for each of them to say `hello` with what it holds, and for those that do not within a short time counts
   what their file says while it is fresh (§2.3's table decides "gone"). Clients **say what they hold, they do not
   ask for it again**: a broker that died took no memory with it, and an export in progress goes on untouched.
3. **An answer is taken only on the connection it was sent on** (`LateGrant`): a `lent` from a broker that died,
   or from a connection since closed and made again to the same broker, is dropped, and the broker counts for a
   client that says `hello` what the `hello` says, not what it had lent on the old connection. A broker that finds
   a higher term in the lock file leaves.
4. **With no broker, never all there is** (`AloneTakesAll`): a process that cannot reach one keeps what it was lent
   and goes on trying to connect. What it takes meanwhile it takes by the files (§2.3), which bound it as they do
   today; a fixed small allowance, as first written, would make a lone `moga` command slower than before the broker.
   Nobody starts a serve only for memory. It never waits on the broker to draw a frame a person is
   looking at: the `now` reserve of §2.3 is each process's own and is asked of nobody.
5. **A closed connection whose process is gone returns what it held at once** (`NoHangup`), and the system says
   "gone" by §2.3's table. **One whose process still lives is counted by its file** until it says `hello` again: a
   connection can close without a death, and room lent out from under a living holder is lent twice (the monkey's
   `counted`).
6. **Each process still measures itself and listens to the system** (§2.4, F9). The broker is told what a client
   measures (`holds`) and lends against the larger of said and measured; it is not the backstop, the process is.
7. **What is lent is held once the files leave room for it** (`LoanUnchecked`): the client publishes its claim, reads,
   then holds, as a process without a broker does, and what does not fit goes back and is asked for again. A `lent`
   on its way is known to nobody when its broker dies, and a broker's own reading of the files may be a moment old;
   those without a broker take that room by the files. The broker decides who is served, the files that nothing is
   held twice (#2823). The engine does this already: it publishes what it was lent and shrinks to what is left.

**As built, first part** (#2102): the book (`ops/broker/book.ts`), its messages (`ops/broker/messages.ts`), the thread
(`ops/broker/process.ts`) and its start in the serve (`ops/broker.ts`). Settled as it was written:

- **Order.** Who waits is served by class, then by who asked first, and nobody goes past one that waits: smaller asks
  would go on taking the room a larger one waits for.
- **The least.** An ask may say it takes less: a render that draws with fewer pages. It gets what there is once nobody
  gives back more, so it neither waits for another job to end nor starts small beside frames that go in a moment.
- **`moved`** says that a holding is of another class now: a page kept for the next still, taken into use again.
- **`drop`** takes back an ask that still waits (a job cancelled). Its `lent`, if already on its way, comes back as `back`.
- **An ask larger than the whole budget** is answered `never`, not `wait`.
- **Counting.** The largest of what was lent, what the client says and what it measures. The Studio's window counts past
  the `UI_GIB` every budget keeps for it.
- **While an ask waits** the broker leaves a `.want` file, so a process that knows only the files gives back what it
  keeps for later.

**As built, second part** (#2102): MOGA's Node processes ask it (`ops/broker/client.ts`, behind `ops/memory-pool.ts`).

- **Asked in one step, answered in the next.** A borrowing is one synchronous step that its caller tries again when
  refused, and stays so: the first try asks, the answer waits as credit for the next, and the callers wait for the
  broker's word (`nextTry`) where they slept. Credit nobody comes back for in three seconds goes back.
- **A caller that cannot come back** (an encoder started in one step, a synchronous ffprobe) takes by the files, as
  without a broker, and the broker is told what is held. It may go past one that waits; it is half a GiB at most.
- **The page past the pool** (§2.3's ration) is for a job the broker has told to wait, never for one it has not answered.
- **Released and taken again in one turn** goes from one holder to the other here, without a round trip.
- **What goes back is told from two sums, not from the holding** (`BookExact`; `ops/broker/booked.ts`): the client keeps
  what the broker has on its book for it, and gives back what that is past what it holds. A holding does not know: one
  taken by the files, or lent by a broker since gone, is on the next broker's book because the `hello` said it.
- **A broker that is silent for two seconds is left** and the files decide; the process looks again after half a minute.
- **Still open while both ways are in use:** room lent and not yet written in its client's file is unseen by a process
  that decides by the files in that same moment. It is the time of one message, and ends with the last such process.

**As built, third part** (#2102): the Studio's window and the render engine ask it (`engine/src/memory/device/broker.rs`),
from the thread that keeps their account.

- **What is asked for.** The window's first GiB as `now`, room for what plays next as `ahead`, a cache's growth as
  `later`; an engine's as `asked`. One ask stands at a time, and the answer wakes the account.
- **What is granted and not used** counts as `later`: it is the first to go back.
- **What is asked back** lowers the budget at once; the grant goes once the GPU has let go of what it covered, and only then
  is it `back`. For ten seconds after, the cache does not ask for more, so frames are not drawn again between a job's steps.
- **The room a window leaves while somebody waits** (`LANDING`) stays for processes that know only the files. The broker
  writes its `.want` file only while there is one.
- **The first `UI_GIB` of the window** is never asked back: the budget keeps it for the window already.
- **On Windows** the pipe is read and written at once (overlapped), since a plain handle does one at a time.

**Leaving.** The broker leaves with its serve and has no idle time of its own. A client's connection to it keeps the
serve from leaving, as a session does ([shared-serve.md](./shared-serve.md#life)), except that of a process the serve
started itself: a job there already keeps it, and an engine merely kept for the next still must not. To a client a
serve that left is a broker that died, and the next process that needs one starts the serve.

**Versions.** The desktop app and an `npx` copy are updated apart, so the broker a process finds may be older or
newer than itself. `hello` settles one version both speak; within a version, fields unknown to a reader are
ignored and none is ever given a new meaning. If no version is shared the client is `refused`, behaves as rule 4
says, and tells a person once which copy is the older. A newer program never replaces a running older broker by
itself: it asks the serve for the handover of [shared-serve.md](./shared-serve.md#door), and the broker goes with it.
To the clients that is a broker that died: they keep what they were lent and say it to the next (rule 2).

**With processes that only know the files** (the way there). While any released version still keeps the account
in files:

- every process writes its file as PR #2358 has it, whether or not it reached a broker;
- the broker reads the files and counts a process that never said `hello` by its file, as rules 2 and 5;
- a process that knows no broker reads the files and sees everyone, the broker's clients included.

So the two ways see the same holdings and differ only in who decides; the bound of §2.3 holds across both at the
cost of the slower, file-read answer for the old ones. The files stop being read for lending when no supported
version lacks the broker; they stay as what rule 2 reads.

**What of PR #2358 stays, and what goes.**

| Part of PR #2358                                              | Under the broker                                                                                      |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| an entry per process in `<home>/memory/`, with the claim      | **stays**: the record for rule 2 and for old versions; no longer how room is decided                  |
| say, read, hold; the claim that cannot be changed             | **replaced** by `ask` and `lent` for processes that reach a broker; stays for rule 4 and old versions |
| the emergency page, counted                                   | **stays** as §2.3's ration                                                                            |
| one counting rule for Node and Rust (`mib − later`, `UI_GIB`) | **stays**, now applied in one place                                                                   |
| dropping a dead process's entry by its number                 | **stays** for files; for clients, replaced by rule 5                                                  |
| `media/memory` refusals with a reason                         | **stays** (FR18.7); the reason now comes with `refused`                                               |
| `formal/device-memory`                                        | **stays** as the model of the files; `Broker.tla` is beside it                                        |

PR #2358 goes on as it is. File coordination gets nothing beyond what that pull request needs.

<a id="broker-where"></a>

**Where it runs.** Settled by a person on 2026-12-23. This document first said two processes, so that the account
outlives a `moga serve` that dies. Three places were weighed:

|                                                 | For                                                                                        | Against                                                                                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| (a) in the shared serve, on a thread of its own | no process more; found, started, left and updated by the serve's rules, which exist anyway | a serve that dies or is updated takes the account with it, until the next one has heard (rule 2)            |
| (b) a process of its own                        | the account outlives the serve                                                             | a second process always there, with a second set of rules for finding, leaving and versions; it can die too |
| (c) in whichever MOGA process takes the lock    | no process more                                                                            | a command that runs for seconds may be the broker, and every end of one is an account to rebuild            |

**(a).** A process of its own spares none of the recovery: rules 2 to 5 are needed as soon as a broker can die at
all, and the model checks them wherever it runs. What (a) costs is that the account is lost more often, by as much
as the serve dies more often than a broker alone would; **how often that is was not measured**. While there is none,
rule 4 holds: what was lent stays lent, and the frame a person looks at asks nobody. A command that renders with no
serve running starts one, or has rule 4's allowance only.

A thread, not the serving thread, because a call that holds that thread ([shared-serve.md](./shared-serve.md#beside),
S4) would hold every ask on the device. Measured 2026-12-22 in a Linux container with Node 26.15, a bare program with one socket
and nothing of MOGA in it: with the main thread held for a second, 200 answers from the worker each took under 1 ms;
the thread added about 10 MB of resident memory, where a second process took about 47 MB (11 MB of it its own). Not
measured on Windows or a Mac.

**It can be moved.** A client knows a channel and a lock, not a process. If serves turn out to die often, the same
module becomes a process with no change to the protocol or to any client.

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
   nine tenths (rule 5), so that a burst of writes lands in room already there, not on a full disk. That goes for the floor too: a write stops short
   of it, so a sweep that waited for it to be crossed would never come, and a volume full of old frames would refuse every
   new one (`KeepsTaking`). Today 256 MiB. Others keep far more: After Effects 10 GB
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
   As built (#2380): Settings › General › Disk caches says what is held, the most it may be and of how many projects,
   and empties all or the open project's (`caches`, `empty_caches`). It is the sweep of the total, down to nothing of
   what was named: under the same lock, sparing what was used in the last five minutes (`Empty` in `DiskTotal.tla`).
   By kind and by each project is answered by `caches`, not shown; where it is comes with the one folder (D5a);
   Empty of only what nothing can read is not built.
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

**Decided 2026-12-22: the one folder, for all of MOGA on the device, in a place a person can choose.** By default
it is the system's cache place for the user (`%LOCALAPPDATA%`, `~/Library/Caches`, `$XDG_CACHE_HOME`), not the MOGA
home, which holds what must not be lost. What follows from a person choosing the place:

- **One setting for the device**, kept in the MOGA home and read by every process, never per project. The total and
  the room kept free (rules 1 and 2) are worked out on the volume the folder is on.
- **Changing it** starts an empty folder there; the old one is emptied as `upkeep`, not copied (every entry can be
  made again, RC5), and a process still running goes on reading the old one until it is restarted.
- **A place that is gone or cannot be written** (a drive unplugged, rights taken away) is said once (FR18.7) and the
  default place is used until it is back; nothing is kept in a project instead.
- **A place that syncs or is on the network** (a cloud folder, a share) is refused when it is chosen, where MOGA
  can tell, with the reason: last use is kept in a file's modified time (rule 3) and a write must be whole or absent (rule 9), and such
  places promise neither.
- **Names are by content**, with the project nowhere in them, so the same frame in two projects is kept once. What a
  project holds (rule 8) is told from a small list each project keeps of the names it used; Empty for one project
  removes what only that list names.

It is reached in two steps: first a list of the projects' cache folders in the MOGA home with one sweeper over them
(no file moves; closes #2380), then the move. The web keeps what it has (one origin's storage, D4).

On the web: `estimate()` is the budget; caches are best-effort data and are the first to go; persistence is asked
for when a person saves work not yet synced, inside their gesture, not at load ([practice](#practice-disk)); every
write catches the quota error and treats it as "refused", never as "unsaved" for a cache (F12).

### 2.6 Video memory

<a id="video-memory"></a>

D2. **Each process keeps its own account of video memory against the figure the system gives that process.** It sheds
(whole frames, then layers) when it nears the figure, halves its own limit on an out-of-memory error and grows it back
slowly. **Together MOGA's processes keep to one limit for each GPU** ([below](#video-share)), which a person sets, as
they set the memory account's: the system arbitrates between programs, but it does not know what MOGA may take in all,
nor that a clip being exported goes before frames kept for a second play. (Until 2027-01-01 no account spanned
processes; asked for in #3246.)

**Where video memory is the system's memory**, a texture is memory like any other and nothing else knows it: the
memory account would lend the same bytes again to a decoder or a job. So:

1. **Telling.** At start a process asks its adapter. Shared: Metal's `hasUnifiedMemory` (every Apple silicon Mac;
   not an Intel Mac with its own graphics card); Direct3D 12's `UMA`; elsewhere the adapter's kind as wgpu gives it
   (`IntegratedGpu`, `Cpu`). **Cannot tell (`Other`, a virtual adapter) is read as shared**: counting a texture that
   was not memory costs some cache room; not counting one that was is an account lent twice.
2. **One holding, said once.** On a shared device a texture is a **memory** holding, in its class, said to the
   memory account ([§2.3a](#broker), §2.3) by the process that owns it, and it is not also a video memory holding.
   The system's figure for the process stays as a **second limit on the same holdings**, not a second account: the
   process sheds when either is near.
3. **Not counted twice by measuring.** What a process measures of itself (§2.4, F9) may or may not include its
   textures, by system. The broker lends against the larger of said and measured, never their sum; a process on a
   system whose measure leaves textures out adds them before it says what it measures. Which systems do is to be
   measured on each, not assumed (a step-7 task).
4. **A surface two processes refer to** (an `IOSurface` a decoder or the page process made and another draws
   from) **is the holding of the process that made it**; the other says nothing for it. The system keeps it alive
   while either refers to it, so when the maker dies and the other still draws from it, the other says it from
   then on: a holding is never left with no one saying it while its bytes are in use.
5. **No figure from the system.** On a shared device nothing more is needed: the memory account is the limit. On
   one with its own video memory, a fixed share of what the adapter reported at start, halved on an out-of-memory
   error as above; with no size either, the small fixed figure of [§5](#platforms).

**Built so far** (`engine/src/memory/video.rs`): the figure as a second limit on the textures the preview keeps for
later (whole frames, layers), on every device, beside the budget they are already counted in. Once a second the
account's thread asks the system (Vulkan's memory budget, Direct3D 12's through DXGI, Metal's working set) and leaves the kept textures what the
rest of the process does not use, an eighth of the figure kept free. Seven rules:

- **What was let go is in use for a moment longer, and nobody says until when.** So after a give-back the rest is
  known only between two bounds, and the limit moves only as far as both agree. Counted as somebody else's it takes
  more than the figure asked; counted as still there it fills and empties for ever (`VideoMemory.tla`,
  `FreedIsOthers` and `FreedIsHeld`).
- **A refusal is heeded whatever the figure says.** A texture the device has no memory for is not made, the frame is
  drawn and not kept, and what is kept is halved, then grows back over some seconds (`RefusedAgain`,
  `NeverRegains`). Where the system gives no figure this is the only limit.
- **A grant goes back once the GPU has finished.** Every texture let go is counted, and the memory account keeps
  covering it until the view's queue says that all it was given by then is done. Going by the time passed, or by the
  difference in what is held, lends bytes the GPU still reads (`GrantLanding.tla`, `ByTheClock` and `ByDifference`).
- **A full preview at rest is woken for a whole frame more, not for each byte.** The figure moves a little all the
  time. Only the limit that holds the cache back counts, against the least it has been since the cache was full.
- **Whole frames have a limit of their own**: an eighth of the GPU's memory, 1 GB at most, whatever the budget and the
  figure leave (#3236). With those two alone a card with room was filled for a second play that may never come: one play
  of a 60 s film left 3.4 GB. The disk has every frame dear to draw, so past the limit a frame is read back rather than
  drawn; on the drawing thread that costs a copy. Where the GPU works in the system's memory, the eighth is of what the
  system lets it use. Layers are not in it: nothing on disk stands for them (`KeptShare` in `VideoMemory.tla`).
- **A frame is counted at what the driver takes for it**, not at its pixels: rows and tiles are filled up, a third
  more at 694×390 on an NVIDIA card. Layers are still counted at their pixels.
- **Only what is kept for later goes.** Read-ahead and the frame shown are not bounded by it: a clip decoded into
  memory plays on whatever the GPU is short of.

Not yet: on a device with its own video memory the kept textures still count in the memory account too, so it says
more than is held there.

**The hardware decoder asks too** before it opens a clip: DXGI on Windows, NVML for NVDEC on Linux
(`engine/src/media/nvml.rs`), where Vulkan's own figure of what is used leaves out what CUDA holds. A decoder allocates
on a clip's first picture, so what an opened clip is yet to take is promised to it, and clips opened together do not all
count on the same room. On Linux the same eighth stays free. A clip the memory has no room for decodes in software; one
that only frames kept for later are in the way of waits for them to go, a second and a half at most. VA-API says
nothing, and macOS turned none of 64 sessions away (32 took 1.9 GiB of 25), so there no clip is refused for memory.

<a id="video-share"></a>

**One limit for all of MOGA on a GPU** (`engine/src/memory/video/share.rs`, model `VideoShare.tla`, #3246). It is what a
person set (`videoMemory` in the MOGA home's `settings.json`, GiB), else all the GPU has, and an eighth of it stays free
for what a process needs between two looks. It holds on a GPU with a memory of its own; where the GPU works in the
computer's memory the memory account is the limit, and the same bytes are not counted in two places.

Each process says two sums in `<MOGA home>/memory/gpu/<pid>.json`: what it **needs** (all the system says it uses but
the textures it keeps, and what its decoders asked for) and what it may keep for **later**. Everyone reads the others'
and works out its own part. There is no broker: what is asked for is small beside the memory account's, each process can
tell by itself what it may have, and a process that dies leaves one file, which whoever looks next drops.

| State      | What it is                                                  | It leaves by                                                                   | Without the rule          |
| ---------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------- |
| free       | nobody says it                                              | a process says it may keep more, or a decoder asks                             |                           |
| asked      | a decoder said what it needs and holds nothing yet          | held, or a no: the clip decodes in software                                    | `TakenUnsaid`             |
| held       | taken after a look at the others that came after the asking | the clip closes, the cache lets go                                             | `KeptAtOnce`              |
| asked back | kept for later, past a process's part                       | let go at its next look: 1/4 s with others there, at once when a decoder waits | `KeepsAll`, `FirstHasAll` |
| landing    | let go, and the GPU has not finished with it                | the look after the next: until then it is still said                           | `LandingUnsaid`           |
| lost       | its process died                                            | the next that looks drops the entry; the system took the memory back           | `DeadKept`                |

- **What a process uses is what the system says, whoever asked for it in the process.** On NVIDIA's Linux driver that is
  NVML's figure for each process: Vulkan's leaves out what CUDA and NVDEC hold (0.5 GB with four clips). A child that
  has no entry of its own is its nearest ancestor's that has one: an export's ffmpeg encodes on the card (up to
  0.47 GB). Empty blocks of a process's allocator are in use to the others and to a decoder, and room to the process's
  own textures.
- **What other programs hold comes off what is divided**, where the system says it (NVML does: the card's figure less
  MOGA's processes). Divided without that, the processes each give way for the same programs and then fill up again.
- **Saying it does not wait for the disk.** On Linux `<MOGA home>/memory` is a link to a folder in the computer's memory
  (#3272; `engine/src/memory/device/folder.rs`, `ops/memory-folder.ts`). ext4 writes out at once a file that replaces
  another, so an entry waited up to a second behind the preview cache, and a clip's ask with it. The link says where
  the folder is, so processes find each other whatever they were started with; whoever starts first makes it, and the
  last to leave takes it along. A folder of an earlier version is moved once nobody alive is in it.
- **What is needed is never asked back.** What is left of the limit is divided evenly among the processes for what they
  keep for later. A lower limit takes effect at everyone's next look; what is needed past it stays, and nothing is kept
  for later beside it.
- **Said, then looked, then taken**, for more textures as for a decoder: of two that reach for the same room at once,
  each sees the other.
- **A decoder is always answered.** What fits once textures have gone waits for them; what does not fit even then is
  told no at once (`WaitsForGood`). On a card that is full what counts is the textures others do keep, not what they
  said they may: a wait for the latter ends after 1.5 s with a no. Of two that do not fit together the Studio's goes first.
- **An export's encoder comes before the decoders.** On NVIDIA's Linux driver it is a process of its own that takes its
  memory as it opens and ends where there is none, and the film was then encoded on the processor: slower, and 3.7
  times the size at 4K. So what it takes is said before it is tried, room is waited for as a decoder waits, and it is
  never told no: a clip opened later decodes in software instead. An export says which encoder wrote it.
- **While a decoder waits everyone looks ten times a second**, as giving way takes three looks: asked, let go, and out of
  use. At the pace of a quiet process it took 1.1 s, and the film stood still for it; now 0.23 s.
- **What is not being looked at is let go of, whoever has room.** A preview paused for 2 s keeps the picture on screen and
  its photos, not the clips' frames; an engine that only draws covers keeps nothing 1 s after its last, and of all
  projects' such engines at most one waits for more. A clip's frame has only the sizes it is drawn from.
- **A window shown is not refused**, so the total may pass what is filled by as much as needs grew since the last look.
  The eighth is for that.

On a device with its own video memory nothing of this reaches the broker: only what the same frames hold in
system memory does (a copy read back, a decode buffer), as now.

### 2.7 Several projects open

<a id="windows"></a>

Settled 2026-12-22. MOGA opens several projects at once, each in a window of its own, all in **one app process**
with one device, one decode pool and one ledger (`studio/windows.ts`; a stage per view). That stays: the frames a
stage decodes go straight to its drawing, which across processes would be a copy. What was missing is a rule for
which window is served first; today every stage asks the ledger as if it were alone. Model:
`formal/frame-supply/Windows.tla`.

**No share per project.** A window's class follows its state, and the classes of [§2.1](#classes) do the rest:

| The window                              | The frame it shows | Frames ahead of its playhead | What else it kept                    |
| --------------------------------------- | ------------------ | ---------------------------- | ------------------------------------ |
| shown and playing                       | `now`              | `ahead`                      | `later`                              |
| shown, not playing                      | `now`              | `later`                      | `later`                              |
| minimised to the taskbar or the Dock    | `later`            | none read                    | `later`: kept until someone needs it |
| gone: closed, or unloaded into the tray | nothing            | nothing                      | nothing                              |

1. **A shown window always has the frame it shows** (`ShownKept`). It is never taken, by another window or by a
   job, so no open project goes black. `NoFloor` is a focus that may take it.
2. **Among shown windows the one with the focus comes first.** Two projects playing side by side are both `now`
   and `ahead`; when there is not room for both, the focused one takes what the other read ahead, and the other
   plays on with less ahead or a lower quality ([§3.5](#quality)), not both badly (`FocusServed`; `EqualShare` is
   no such right, and the window being watched then gets nothing ahead). The hardware decoder's places go the same
   way: the focused playing window has one, the others decode in software.
3. **A window covered by another is not a state.** It is shown. Whether a window is fully covered is not told
   reliably on every system, and a picture found stopped when the window comes forward costs more than the memory
   saved.
4. **Minimised**: it draws nothing and reads nothing ahead (`MinReadsNothing`); **its sound plays on**, because
   minimising is not a command to stop (a person listens to a voice-over or a track while reading the script
   elsewhere); a setting "pause when in the background", off by default, is for those who want it to. What it had
   read is **kept until someone needs it**, not thrown away (`KeptUntilNeeded`; `ThrowOnMinimise` is the other
   way, and coming back then waits to read it all again, which people report as a fault in other editors,
   [§11.2](#practice-frames)). Brought back, it shows its frame at once.
5. **Gone** (the window closed, or the app in the tray with its interface unloaded,
   [shared-serve.md](./shared-serve.md#tray)): the stage, its decoders, everything it held and its video memory
   are given back (`GoneHoldsNothing`; `KeepOnUnload`). When no window is left the app's device is released too.
   That matters most on Direct3D 12, where the device keeps the memory of the commands of every heavy frame drawn
   (#2936). It goes 30 seconds after the last view, the one timer here: NSH sees that a view went, not whether another
   follows, and a new device makes every pipeline again. What the stage held goes at once.
   The project's files and state are in the serve and on disk, not in the app, so nothing is lost.
6. **A state changes, the class changes at once.** Losing the focus, being minimised or closed re-ranks what the
   stage holds in that step; nothing of the stage's waits for a timer.

**Two levels.** Inside the app the ledger divides among stages by the table, with no message to anyone. To the
rest of the device the app asks the broker ([§2.3a](#broker)) for the sum by class, as any process does; an export
is `asked`. So what a minimised window kept goes before an export is refused, and a window being watched gives
nothing to an export.

**What one process costs.** A lost device or a crash takes every open window with it; each stage builds itself
again and no project data is lost. And the system shows one figure for all projects, so **every holding carries
its project**, and the cache bar says what each open project holds, as [§2.5](#disk-total) rule 8 does for disk.

**A window made smaller** is none of these: the preview decodes and draws for the pixels it shows
([§3.5](#quality)), so it holds less in the same class.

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
| **Whole frames on the GPU** (`FrameCache`)           | place key (where, which edit)                                                                                                        | the frame is exact; room within the headroom (one eighth kept free)                    | longest unused; all of it under pressure                                       | a bake stops when its generation passes         | not found under the new key; **an undo finds it again under the old one**                   |
| **Read-back queue**                                  | place key                                                                                                                            | a kept frame not yet on disk; at most `IN_FLIGHT` (3), each charged `later`            | dropped under pressure (written again later)                                   | with its frame                                  | a write under an old key is still true to that key; it may finish                           |
| **Whole frames on disk** (`out/baked/engine/`, MOG2) | place key, the files' stamp                                                                                                          | the store answered that it took these bytes; or the file was read and passed its check | by the disk total, in keep order, never one used in five minutes or on its way | a file beside the name is removed               | nothing to do: the key says what it shows                                                   |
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

### 3.1a Which source: by what it costs

<a id="source"></a>

Direction settled 2026-12-23; the figures are to be measured. A frame is kept for one reason: getting it back
costs less than drawing it. So the tier a frame comes from is **chosen by cost, not by a fixed order**:

- **From memory when it is there**: nothing is cheaper.
- **Else from disk only if reading it is expected to cost less than drawing it.** The engine knows how long each
  frame took to draw, and how long a read with its check and upload has been taking on this device; both are kept
  as running figures, and a frame whose draw is the smaller is drawn.
- **A frame that is cheap to draw is not written to disk at all**: it would never be read, and writing it costs a
  read-back, room in the disk total and a place in the queue that a heavy frame needs. It is kept in memory as any
  other.

"After a rest every frame is on disk" therefore becomes "every frame **worth keeping** is on disk": after a rest
the frames drawn again to be written are the heavy ones only. Each source is exact by the rules of
[§3.1](#frames) whichever is chosen, so this adds no property to the models: a wrong choice costs time, never a
wrong frame. What it adds is two acceptance figures ([§7](#acceptance), A1 and A1a).

Why: a 4K measurement of PR #2386's disk tier on a Mac (four rounds, wide spread, cause not yet found) put a
replay of heavy frames at a median of 11–13 ms against about 25 ms before, with a higher 95th percentile, and more
frames skipped on the first play and on a replay of light frames. That is one device and an unexplained spread:
enough to drop the fixed order, **not enough to set the line** between light and heavy. Not known: whether the
higher 95th percentile is the read itself or a read and a draw wanting the same thing (a decoder, an upload).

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

A bake has no class of its own. Frames about to be played (inside the playhead window, §3.2) are baked as
`ahead`; the rest of a composition is `later`. Which it is follows from where the playhead is, and changes when
the playhead moves; it never changes because a bake waited (D7).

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

| Tier                   | In the name                                                                                                                                                   | Not in the name                                                                               | Read by an export                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Page frames            | CSS size, scale, export or preview, the shim's text (`engine/src/outside/mod.rs:103-128`)                                                                     | the page renderer's version (F14)                                                             | its own only; **a preview looks for an export's first, then its own** (`engine/src/outside/handed.rs:258-262`), never the other way |
| Whole frames on disk   | that it is a preview's, width, height, format, the engine's version (`engine/src/frame_cache/disk.rs` `name`)                                                 | — (motion blur turned off changes what the frame draws, so its content names it apart: #2533) | never: "Exports never use it" (`engine/src/frame_cache.rs`)                                                                         |
| The web preview's bake | the frame as laid out at its resolution, and that it is a preview's (`runtime/engine-bake.ts`)                                                                | as above                                                                                      | never                                                                                                                               |
| Preview resolution     | in both of the above: a share of the composition's pixels (`studio/features/preview-quality.ts`, five steps from full to a sixteenth in `core/bake-scale.ts`) | —                                                                                             | an export asks for no scale                                                                                                         |

**How the picked resolution is drawn** (#2407). It is a share of the composition's own pixels. On the native stage a
view that already shows fewer pixels than that draws no fewer (a 4K composition fitted in a 1,900-pixel view at half);
zoomed in, the view is drawn at the picked share and scaled up. Full draws every pixel of the view, zoomed in too. The
web stage draws the canvas at the share and the page scales it. A frame is kept, written and named at the pixels it was
drawn at. No stand-in is drawn after a switch: the picture on screen stays until the frame at the new resolution
replaces it. Web pages follow by whole steps: they are painted at a half or a quarter of their size, the nearest that is
not under the picked share or, in a view that shows the composition smaller than that, under what the view shows (#3203). So
at full too, a 4K page in a view 700 pixels wide is painted at a quarter; zoomed in, or in an export, it is whole. A page is laid out as at its whole size whatever it is painted at
([how](gpu-engine.md#smaller-pages)), and its old picture stands in until the new one is here.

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

| Kind                                          | Drawn at                              | Name carries                                      | Reuse across resolutions                                                                                                                                                                                   |
| --------------------------------------------- | ------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Footage, decoded                              | its own size (or the proxy's)         | the file, and proxy or original                   | the same decoded frame serves every resolution; scaling is the GPU's                                                                                                                                       |
| What the engine draws (shapes, text, effects) | the picked size                       | nothing of its own; it is in the whole frame      | none; cheap in proportion to the pixels                                                                                                                                                                    |
| Steady layers                                 | the picked size                       | the pixel size                                    | one entry per size; old sizes go first                                                                                                                                                                     |
| **Code layers (pages)**                       | CSS size × scale, by the page process | CSS size and scale                                | **none: a page drawn smaller is painted anew**, not the large one scaled; its script and a canvas's own buffer cost the same at every size, so a page that is mostly those saves less than the engine does |
| Whole frames                                  | the picked size                       | size, format, engine version, **and who drew it** | a stand-in only (rule 3)                                                                                                                                                                                   |

A quarter-size frame is a sixteenth of the bytes, so keeping both sizes costs little; the budgets are in bytes and
need no rule per size.

### 3.6 Pages

<a id="pages"></a>

D3. A page is drawn by another program, so "exact" is a property it must have, not one the engine gives it. The
shim gives it to an ordinary page without the page doing anything: `engine/src/outside/shim.js` puts
`requestAnimationFrame`, the timers, `performance.now`, `Date` and the animations' clock on the frame's time and
seeds `Math.random`; `html-pages.md` §1 asks no declaration. So **a page's frames are kept by default.**

What is not kept:

|                                                                                                                                                 | Today                                                                                                                                                                                                                                                                                                                                                                                 | Rule                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A page on the web (`http(s)` src)                                                                                                               | not kept: `outside::kept` (`engine/src/outside/mod.rs:94-96`)                                                                                                                                                                                                                                                                                                                         | stays                                                                                                                                                                                                                                                                        |
| A local page that loads from the network, starts a worker or a live connection, or reads the audio clock, a camera or a microphone when it runs | not kept, **seen where it happens** (F24): the renderer sees a request leave for the web, and the shim (`__moga.live()`) the rest. What was kept of the page since it was opened is taken away again. A published version of a package (`three@0.180.0` at jsDelivr, unpkg or cdnjs: `outside::fixed_address`) is not such a load: it never changes, and the page's own files name it | as built. A file of the project outside the page's own folder is not in the folder's hash (F14)                                                                                                                                                                              |
| What neither sees: an `AnalyserNode`'s data, a file read late by a script that does not wait for it                                             | kept, and may differ from one drawing to the next                                                                                                                                                                                                                                                                                                                                     | the shim's text is in every page frame's name, so old frames are not read as new ones when it learns more.                                                                                                                                                                   |
| A page the `html/unexact` check failed (drawn twice in different orders, pictures differ; `moga-gpu.rs:1064-1113`)                              | the check is optional and its result is not kept anywhere                                                                                                                                                                                                                                                                                                                             | a fail marks the folder as above. The check is too dear to be the way in (it draws everything twice); instead, **as `upkeep`, one kept frame in many is drawn again and compared**, and a difference is `html/unexact` said to the person, the mark set, the frames dropped. |

And, as for every frame, each page must have answered for this generation and this frame (§3.1, rule 1).

What others do ([practice](#practice-frames)): After Effects names a cached result by a hash of every input and
leaves exactness to the effect; EffectCraft keeps a hand-written list of effects that read time, with a test that
the list is complete, and takes a plug-in's word that it is exact, with no check. A check by sampling is more than
either does.

### 3.7 Fewer copies where memory is shared

<a id="copies"></a>

An optimisation, proposed 2026-12-22, **for Apple silicon only and only where measuring says so**. It changes no
requirement and waits on nothing above; other systems keep the paths they have.

On Apple silicon the processor and the graphics processor read the same memory, so a picture one of them made need
not be copied for the other. Much of MOGA already works so (read in source at `f145a7b79`, not measured here):
video decode (`engine/src/media/apple.rs`, `engine/src/apple_surface.rs`), hardware encode
(`engine/src/encode/apple.rs`) and CEF's painting inside its own process (`engine/src/outside/cef.rs:418-441`), all
through `IOSurface`s wrapped as textures. Three paths still copy:

|     | Path today                                                                                                                                                                                                                   | What could go                                                                     | What is known                                                                                                                                                                                                             |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **A page in the native preview**: the page process reads pixels back, sends them over HTTP through `moga serve` (`server/pages.ts`, `POST /api/pages`), the preview uploads them (`studio/ext/moga-native/src/pages.rs:207`) | the read-back, the HTTP carry and the upload: the two processes share the surface | no figure for this path. Beside it: HTTP alone carries 84–90 4K frames a second (11 ms a frame), an upload is 3.8 ms                                                                                                      |
| 2   | **Reading a kept frame**: decoded into memory, then `write_texture` (`engine/src/outside/cache.rs:211`, `engine/src/frame_cache.rs:233`)                                                                                     | the upload: decode into memory the graphics processor reads                       | 4K: decode 36 ms (checksum 6.7, zstd 28.4, restoring rows 1.0), upload 3.8 ms. Metal alone: copy 2.77 ms, a buffer used in place then blitted 0.85 ms. **At most about 3 ms of 42**: the decode is the cost, not the copy |
| 3   | **Writing a kept frame**: read back from the graphics processor, then compressed (`engine/src/outside/cache.rs` `keep`, `engine/src/frame_cache/disk.rs:309`)                                                                | the read-back                                                                     | no figure. It is `later` work off a person's path: the gain would be bakes done sooner, nothing a person waits on                                                                                                         |

Figures: `bench/live-or-bake/README.md` (Apple M2 Pro, earlier commits; not run again here).

**Shared memory is not a copy saved by itself.** What each candidate must answer before it is built:

- **Layout.** A texture's rows are padded to the device's alignment and a surface has its own bytes per row; kept
  frames are tight RGBA with straight alpha and CEF's surfaces are BGRA. A path with no copy keeps the conversion
  on the graphics processor, and it must give **the same bytes** as today's (below).
- **What wgpu opens.** Wrapping an `IOSurface` as a texture goes under wgpu to Metal, as `cef.rs` and
  `apple_surface.rs` already do; a buffer used in place (`newBufferWithBytesNoCopy`) needs page-aligned memory and
  is not in wgpu's own interface either. Both tie the code to one backend and are kept behind the Apple modules.
- **Who may write when.** Memory the graphics processor is still reading must not be written: a surface is handed
  over, used and handed back (its use count), never reused by the maker on a timer. A pool with a returned message,
  not a guess.
- **Across processes** (candidate 1). A surface crosses as a Mach port, which HTTP and Node cannot carry: the page
  process and the preview need a channel of their own, and `moga serve` then only introduces them. This is most of
  the work of candidate 1.
- **The account.** A shared surface is its maker's holding (§2.6 rule 4), so candidate 1 moves a preview's page
  frames from the preview's account to the page process's; the page-frame store's limit moves with them.

**The bar.** A candidate is built only if, measured first:

1. **Same pixels**: every frame of the mixed fixture (#2378), read back, is byte for byte what today's path gives,
   with alpha, at odd sizes and at each preview resolution. Not close: equal. A candidate that cannot be made equal
   is dropped, because the names of kept frames (§3.1) promise the picture, not the path.
2. **Worth it**: on the reference Mac (M2 Pro, the bench's), the frame's whole path, from asked to shown, is
   shorter by **at least 2 ms at the 95th percentile for a 4K frame, or a tenth**, whichever is more, over two runs
   each way started under the same load; and peak memory does not rise.
3. **Measured where it is paid**: the path's own steps timed apart (read-back, carry, upload, draw), so that a gain
   is traced to the copy and not to something else that changed.

By the figures there are, 2 does not reach the bar unless the decode gets much faster first, 3 has nothing to say it
does, and **1 is the one to measure first**: it may drop three steps at once, and its cost today is the least
known. None is planned until its measurement is in; this section is a list of what to measure, not of work agreed.

## 4. What happens when

| A person…                                        | Classes at work                       | What gives way                                                                          | What they see                                                                                                            |
| ------------------------------------------------ | ------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **plays**                                        | draw `now`; window forward `ahead`    | bakes pause; `later` frames given back if `ahead` needs the room                        | frames from memory, else from disk or drawn, whichever costs less ([§3.1a](#source)); a late second is marked for baking |
| **scrubs**                                       | draw `now` only                       | everything else; waiters for frames left behind are cancelled                           | each frame exact or marked not final, never an older document                                                            |
| **pauses**                                       | the frame `now`, then outward `later` | nothing                                                                                 | the cache bar fills outward from the playhead                                                                            |
| **edits** (or undoes, switches, replaces, tunes) | generation rises; draw `now`          | bakes of the old generation stop; their answers are dropped                             | the new frame; after an undo the old frames are found again                                                              |
| **exports beside a preview**                     | export `asked`, preview as above      | bakes stop; kept frames given back down to what `asked` needs; the window's depth falls | preview stays live, less far ahead; the export does not stall behind the preview's cache                                 |
| **opens a second window**                        | each window `now` inside the reserve  | both hold fewer frames                                                                  | both live                                                                                                                |
| runs **short of memory**                         | §2.4                                  | `upkeep`, `later`, then depth                                                           | the cache bar empties; a job that cannot start says why (`media/memory`)                                                 |
| runs **short of disk**                           | writes refused                        | caches pruned in keep order to the floor; then no more writes                           | frames stay in memory only; nothing counts as stored that was not                                                        |
| **closes and opens again**                       | reads `later`, the playhead's `now`   | —                                                                                       | frames found on disk after their check; a damaged one is made again                                                      |
| has a process **die**                            | —                                     | its entry and its half-written files are swept                                          | the others get the room back within seconds                                                                              |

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

|        | Question                                                   | Options                                                                                                                                                                                                                                     | Recommended                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------ | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **D1** | Who keeps the device's memory account?                     | (a) a file per process, read by all (built; PR #2358 makes it race-free) · (b) one broker process that every member registers with (Adobe's memory balancer) · (c) no account, only the system's pressure signals (Chromium)                | **(b) in the long run, with (a) as the way there and (c) as the backstop**, decided 2026-12-22. PR #2358 goes on unchanged; file coordination grows no further than it needs. The broker runs in the shared serve on a thread of its own, decided 2026-12-23 ([why](#broker-where)). The design is [§2.3a](#broker). [Practice](#practice-memory).                                                                                                                                                                                                                                                                                                                                     |
| **D2** | Video memory (#2104)                                       | (a) no account, estimates at admission · (b) an account per process against the figure the system gives that process, halved on an out-of-memory error and grown back slowly · (c) one account across processes                             | **(b), and where video memory is the system's memory it is also said to the memory account, once**, agreed 2026-12-22 (a person confirmed the shared-memory rule that (b) was proposed with). Every platform gives a figure per process that moves and tells the app to watch it and shed ([practice](#practice-gpu)); (c) needs every driver to report alike, which they do not. The rule is [§2.6](#video-memory); #2104's "one account per device" is to be rewritten to it. Since 2027-01-01 the processes also keep to one limit together ([here](#video-share), #3246): not (c), for each still goes by its own figure, and a driver that gives none only leaves that limit out. |
| **D3** | Which frames with a page are kept (#2385)                  | (a) none (today, native) · (b) every local page by default; not a page on the web, not one seen loading from the network or starting real-time work, not one the `html/unexact` check failed · (c) only pages that declare themselves exact | **(b)**, direction agreed 2026-12-22. The rule is [§3.6](#pages).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **D4** | What browser storage gives up first                        | (a) today: synced media first, caches never · (b) caches first, then synced media, never what is not synced; ask to persist and show the answer                                                                                             | **(b)**, decided 2026-12-22: caches first, then media that is synced, never what is not synced, and nothing that is in use, whichever kind; persistence is asked for and a person is told the answer. RC5.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **D5** | Disk total across projects (#2380)                         | (a) per project only · (b) one total for all of MOGA on a device and **no figure per project**, least recently used first whatever the project                                                                                              | **(b)**, agreed 2026-12-22: the total is for the device, a project has no budget of its own, and room is kept free rather than filled to the line, with the floor of D5b as recommended (5 % of the volume, 2–10 GiB). The design is [§2.5](#disk-total); and D5a, decided the same day: one folder for the device, in a place a person can choose.                                                                                                                                                                                                                                                                                                                                    |
| **D6** | May an export read frames that were kept?                  | (a) never: an export draws every frame · (b) by a switch a person turns on, off by default: an export reads frames kept under an export's own name, checked (Premiere's "Use Previews") · (c) always, when the name matches                 | **(a) for what the engine draws, (b) later if exports that change little prove slow; a page's frames under an export's name are read, as a picture sequence** ([§3.4](#frames)), agreed 2026-12-22. Quality is in every name either way ([§3.5](#quality)).                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **D7** | Should waiting work age into a higher class?               | (a) no; the reserve and the ration keep it moving · (b) yes                                                                                                                                                                                 | **(a)**, decided 2026-12-22. Nothing rises by waiting: ageing lets a bake overtake a scrub, and the model shows (a) is enough for `asked`. A bake of what is about to be played is `ahead` from the start, by what it is for, not by how long it waited ([§3.3](#frames)). `later` may wait for ever by design.                                                                                                                                                                                                                                                                                                                                                                        |
| **D8** | Two projects playing in two windows, and not room for both | (a) the focused window first, the other with less ahead or a lower quality · (b) equal shares                                                                                                                                               | **(a)**, decided 2026-12-22 ([§2.7](#windows)). Equal shares can leave both stuttering.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **D9** | A window not being looked at                               | covered: (a) a state of its own · (b) the same as shown. Minimised: (a) plays on, sound only, nothing drawn or read ahead, what it read kept until needed · (b) paused · (c) its cache dropped                                              | **covered (b), minimised (a)**, decided 2026-12-22, with a setting to pause in the background, off by default. Closed or in the tray: everything given back ([§2.7](#windows), [shared-serve.md](./shared-serve.md#tray)).                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

Each row says what a person settled and when. The document stays proposed until it is reviewed as a whole. Why each recommendation is what it is, against what others do, is
[§11](#practice).

## 7. Acceptance

<a id="acceptance"></a>

Figures to hold on the fixtures of #2378 (mixed: footage, a page, steady layers; 1800 frames) and the loads of
#2379. Those marked † have no baseline yet (#2103 has BEAR-PC baselines for single mechanisms only); the figure is
a target to confirm at first measurement, not a result.

|       | Measure                                                                                                           | Target                                                                                                                 |
| ----- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| A1    | Frames **worth keeping** ([§3.1a](#source)) acknowledged on disk after one play-through and a rest, mixed fixture | all of them; with every frame counted as worth keeping, 1800 / 1800 (PR #2386 reports 1740 / 1740 with pages excluded) |
| A1a † | A replay of frames that are cheap to draw, against the same frames with the disk tier off                         | no more frames skipped, and no higher 95th percentile; the line between cheap and heavy is set by this measurement     |
| A2    | Hits from disk after close and reopen                                                                             | ≥ 1799 / 1800                                                                                                          |
| A3    | Writes of a frame that is not exact (`/baked/engine/`)                                                            | 0, with the control: a page held back must produce 0                                                                   |
| A4    | Frames shown as exact whose page is from another generation, over the real-stage monkey of §8.4                   | 0                                                                                                                      |
| A5    | Sum said in `<home>/memory/` at every sample, export beside preview beside a proxy job                            | ≤ budget + reserve + one ration                                                                                        |
| A6    | Time from a process's death to its entry gone                                                                     | ≤ 5 s †                                                                                                                |
| A7    | Time for a paused window to give back after the budget falls                                                      | ≤ 2 s †                                                                                                                |
| A8    | Scrub: time to the frame under the hand, p95, with a bake running                                                 | no worse than with none, within 10 % †                                                                                 |
| A9    | Export beside a paused preview: frames per second against export alone                                            | ≥ 90 % †                                                                                                               |
| A10   | Cache folders' total against the device total, after an hour of mixed use                                         | never above; free disk never below the floor                                                                           |
| A11   | Web: a person's unsynced media removed for room                                                                   | 0                                                                                                                      |

## 8. Checking it

### 8.1 What the existing models cover, and do not

| Model                                                                                                       | Covers                                             | Does not                                                             |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------- |
| `formal/play-ledger`                                                                                        | one process, two classes, a frame cache giving way | several processes; says outright it does not bound use by the budget |
| `formal/frame-disk` (`FrameDisk`, `FrameWrite` with `FalseAck`, `ViewRemoval`)                              | one writer, a false acknowledgement                | damage found on read; pages; an edit under the write                 |
| `formal/page-cache` (six modules)                                                                           | the page frame store                               | its join with whole frames                                           |
| `formal/play-clock`, `cache-strip`, `gpu-slots`, `stage`, `engine-session`, `clip-stills`, `display-target` | each its own mechanism                             | anything across two of them                                          |
| `formal/export`, `formal/media`                                                                             | readback order, sound; never a proxy in an export  | an export beside a preview                                           |
| `formal/opfs`                                                                                               | the project mirror in one tab                      | the frame caches in it, quota                                        |
| `formal/ledger`                                                                                             | the Hub's chunk ledger                             | memory (the name misleads)                                           |
| PR #2386 `FrameWindow`, `PausedRead`; PR #2358 `DeviceMemory`, `Shared`, `Pages`                            | the window; claims                                 | not merged; see §2.3 and §3.2                                        |

Nobody modelled: a broker; the memory files across processes with classes, a dead holder, pages and whole frames and the disk
together across an edit, an export beside a preview. `formal/frame-supply` is those, and only those; it repeats no
existing model's detail (one frame, one page, the store as one cell).

The disk total across caches and projects (FR18.6) is `DiskTotal`. Still not modelled, anywhere: more than one hardware decoder
place, cores, the layer cache's rank inside `later`, two processes writing one cache folder, video memory.

### 8.2 The five models

Run: `pnpm verify:frame-supply` (`node formal/frame-supply/check.mjs`), TLC from `tla2tools` 1.7.4, Java 21,
`-Xmx1g`, two workers' worth of cores, 2026-12-22, Windows 11: exit 0, all thirty-two configurations gave what was
expected, in one whole run.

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

**`Broker`** ([§2.3a](#broker)): two clients (frames for `later` that would fill the budget of 3; a job a person
asks for at any moment, needing 2), an allowance of 1 with no broker, one broker death, one client death, so two
terms. Safety `TypeOK`, `OneBroker`, `NoOverLend` (held ≤ budget + what was taken of the allowance), `BookCovers` (a
broker never counts a connected client for less than it holds); liveness `Served` (the job is served, or its
process died) under weak fairness of starting, connecting, lending, asking back, giving and noticing a death.

| Configuration     | Switch off   | Result                     | States |
| ----------------- | ------------ | -------------------------- | ------ |
| `Broker`          | none         | no error                   | 19,079 |
| `TwoBrokers`      | `OneLock`    | `OneBroker` violated       | 7      |
| `LendUnheard`     | `Rebuild`    | `NoOverLend` violated      | 9,739  |
| `LateGrant`       | `Fenced`     | `BookCovers` violated      | 1,288  |
| `LendBeforeGiven` | `YieldFirst` | `BookCovers` violated      | 686    |
| `AloneTakesAll`   | `Offline`    | `NoOverLend` violated      | 9,624  |
| `NoHangup`        | `Hangup`     | temporal property violated | 16,731 |

**`Windows`** ([§2.7](#windows)): two windows in one app, a budget of 3 (a frame is one unit), each window shown,
minimised or gone, playing or not, one focus. Safety `TypeOK`, `NoOver`, `FocusShown`, `ShownKept`,
`GoneHoldsNothing`; on every step `KeptUntilNeeded` (what was read ahead is taken only from a window that goes or
when nothing is free) and `MinReadsNothing`; liveness `FocusServed` (the focused window, playing, gets a frame
ahead) under weak fairness of reading ahead.

| Configuration     | Switch off | Result                      | States |
| ----------------- | ---------- | --------------------------- | ------ |
| `Windows`         | none       | no error                    | 137    |
| `NoFloor`         | `Floor`    | `ShownKept` violated        | 52     |
| `EqualShare`      | `Focus`    | temporal property violated  | 137    |
| `KeepOnUnload`    | `Release`  | `GoneHoldsNothing` violated | 5      |
| `ThrowOnMinimise` | `Lazy`     | `KeptUntilNeeded` violated  | 22     |
| `ReadsMinimised`  | `Quiet`    | `MinReadsNothing` violated  | 20     |

**`DiskTotal`** ([§2.5](#disk-total)): two projects of two files each on a volume of six, a total of two, two sweepers, a
person's own files that grow. Safety `TypeOK`, `RoomLeft` (no write of ours takes the room to be left), `UseSpared`,
`OneSweep`; liveness `Settles` (once nobody reads or writes, the caches come down to what they may hold) and `KeepsTaking` (a new file
then has room again while the caches hold one nobody uses).

| Configuration   | Switch off   | Result                     | States |
| --------------- | ------------ | -------------------------- | ------ |
| `DiskTotal`     | none         | no error                   | 22,951 |
| `BlindWrite`    | `ReadsFloor` | `RoomLeft` violated        | 426    |
| `OwnOnly`       | `SeesAll`    | temporal property violated | 19,392 |
| `OldLook`       | `LooksAgain` | `UseSpared` violated       | 310    |
| `DeadLock`      | `Breaks`     | temporal property violated | 10,080 |
| `TwoSweeps`     | `Locks`      | `OneSweep` violated        | 151    |
| `WaitsForFloor` | `MakesRoom`  | temporal property violated | 22,951 |

It leaves out the order between kinds, sizes, and two writers that look at the room at the same moment. Its monkey is in
`test/cache-sweep.test.ts`: the same actions on real files, with the lock of a dead process and half-written files.

`Windows` is small on purpose: the other processes are `Lending` and `Broker`; sound, sizes, a third window and the
decoder's places are not in it.

The first version of this model passed `NoHangup`: the job always connected before the frames were lent, was
served first and was done before anything could die holding the budget. The job now arrives at any moment
(`Wake`), and the control bites. `Broker` leaves out: time (the wait of rule 2 is "every living client said
hello"; counting by file after the wait is in the monkey), a connection that closes with both ends alive, versions,
a process started in a dead one's place (all four are in the monkey), more than one unit a message, and what the
old processes do with the files meanwhile (`Lending` is that).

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

**The broker's monkey.** `test/broker-monkey.test.ts` over `test/monkey/broker.ts`, in the fast list; replay
`SEED=2401 STEPS=400 node scripts/tests.ts fast test/broker-monkey.test.ts`. A second reference machine, of
[§2.3a](#broker) alone: four clients (frames for `later` that would fill a budget of 4, two jobs a person asked
for, a newer program's frames), brokers that speak versions 1–2, 1 only or 2 only and clients likewise, the files
each process writes, and answers on their way. Twelve steps, each mapped to `Broker.tla`'s action or marked as one
the model lacks: `start`, `race` (two started in one step), `leave` (a crash, or leaving when idle), `connect`,
`grace` (the wait is over; the silent are counted by file), `ask`, `recv`, `give`, `back`, `cut` (the connection
closes, both ends alive), `die`, `again` (a new process in the dead one's place). Rules after every step:
`OneBroker`, `NoOverLend`, `BookCovers`, `Spoken` (a connection speaks a version both ends have), `DeadHolding`
(no broker counts a process that is gone). Eight guards, each turned off in turn as above: `oneLock`, `rebuild`,
`fenced`, `yieldFirst`, `offline`, `hangup`, `counted`, `versions`.

Run (2026-12-22, Node 26.14, Windows 11): 10 tests pass with the default seed and seeds 1, 5, 42, 999, 31337,
123456, and with `SEED=7 STEPS=20000`. Shortest walks for a guard off: `oneLock`: `race`; `versions`:
`start, connect`; `hangup`: `race, grace, die`; `fenced`: `start, connect, grace, ask, leave, start, connect, recv`
(the answer of a dead broker arrives after the client said hello to the next); `offline`: eight `ask`s with no
broker. It has no liveness rule: that a job is served is `Served` in the model.

**What writing it changed in the design**: rule 3 first fenced an answer by the broker's term, and rule 5 first
read every closed connection as a death. A connection cut and made again to the same broker breaks the first (the
old answer has the right term), and room lent out from under a client that was only cut off breaks the second;
both rules are now as written, by connection and by whether the process lives.

**The windows' monkey.** `test/windows-monkey.test.ts` over `test/monkey/windows.ts`, in the fast list; replay
`SEED=2401 STEPS=400 node scripts/tests.ts fast test/windows-monkey.test.ts`. A third reference machine, of
[§2.7](#windows): three windows and a budget of 4, so that a frame is taken from one of two others. Six steps, each
an action of `Windows.tla` (`show`, `minimise`, `unload`, `point`, `toggle`, `fill`); the rules of the model
after every step, and `FocusServed` at the end of the walk. Five guards, each turned off in turn: `floor`,
`focus`, `release`, `lazy`, `quiet`.

Run (2026-12-22, Node 26.14, Windows 11): 7 tests pass with the default seed and seeds 1, 5, 42, 999, 31337,
123456, and with `SEED=7 STEPS=20000`. Shortest walks for a guard off: `release`: `show, unload`; `lazy`:
`show, toggle, fill, minimise`; `quiet`: `show, minimise, toggle, fill`; `floor`:
`show, show, toggle, show, point, fill` (three windows fill the room, and the focused one takes a frame another
shows).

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

| Requirement                 | Parameter | Rule                                                                                 | Model                                                                                                         | Monkey                                                                                                       | Gap                                                                                                                                                                                                     |
| --------------------------- | --------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR18.1 budgets              | DP18.1    | every account has one figure                                                         | —                                                                                                             | `short` sets it                                                                                              | memory: **no model**; what is kept in video memory under the system's figure: `VideoMemory.tla` ([§2.6](#video-memory)), and under one limit for all processes: `VideoShare.tla` ([here](#video-share)) |
| FR18.2 classes              | DP18.2    | strict between classes                                                               | `Lending` ranks                                                                                               | `LaterGivesWay`                                                                                              | `ahead` and `upkeep` are not in the model (three classes of five)                                                                                                                                       |
| FR18.3 never over-lent      | DP18.3    | `NoOverLend`, `Told`; `OneBroker`, `BookCovers`, `Spoken`                            | `Lending`; `ReadThenTake`, `UnsaidFirst`; `Broker`; `TwoBrokers`, `LendUnheard`, `LateGrant`, `AloneTakesAll` | `Told`; guard `said`; broker monkey: guards `oneLock`, `rebuild`, `fenced`, `offline`, `counted`, `versions` | bound is on what is said, not measured (F9); old and new processes side by side is in neither                                                                                                           |
| FR18.4 giving back          | DP18.4    | `AskedSettled`, `NowServed`; `Served`                                                | `Lending`; `NoGiveBack`, `NoCourtesy`; `Broker`; `LendBeforeGiven`                                            | `LaterGivesWay`; guard `giveBack`; broker monkey: guard `yieldFirst`                                         | the idle tick's timing is a measurement (A7)                                                                                                                                                            |
| FR18.5 after a death        | DP18.5    | `DeadForgotten`, `IdleClean`; `Served`                                               | `Lending`; `NoSweep`; `Broker`; `NoHangup`                                                                    | `DeadHolding`; guard `sweep`; broker monkey: guard `hangup`                                                  | half-written files: monkey only (`atomic`)                                                                                                                                                              |
| FR18.6 disk total           | DP18.6    | total ≤ budget; in-use spared                                                        | —                                                                                                             | `Bounded` (one disk, six frames)                                                                             | `DiskTotal`; `BlindWrite`, `OwnOnly`, `OldLook`, `DeadLock`, `TwoSweeps`, `WaitsForFloor`                                                                                                               |
| FR18.7 pressure said        | DP18.7    | a refusal carries a reason                                                           | —                                                                                                             | —                                                                                                            | **nothing checks it**; a product test when built                                                                                                                                                        |
| FR18.8 the window looked at | DP18.8    | `ShownKept`, `FocusServed`, `GoneHoldsNothing`, `KeptUntilNeeded`, `MinReadsNothing` | `Windows`; `NoFloor`, `EqualShare`, `KeepOnUnload`, `ThrowOnMinimise`, `ReadsMinimised`                       | guards `floor`, `focus`, `release`, `lazy`, `quiet`                                                          | sound while minimised, the decoder's places, a holding carrying its project: **checked by nothing**                                                                                                     |
| FR2.1 the frame first       | DP2.1     | `NowServed`; `Settles`                                                               | `Lending`, `FrameSupply`                                                                                      | `Settles`                                                                                                    | no wait on the drawing thread (F17) is checked by nothing                                                                                                                                               |
| FR2.2 never an old picture  | DP2.2     | `ShownHonest`                                                                        | `FrameSupply`; `UntaggedPage`, `DroppedQuietly`                                                               | `ShownHonest`, `Settles`; guards `tagged`, `reask`                                                           | —                                                                                                                                                                                                       |
| FR2.3 reuse                 | DP2.3     | `CacheSound`                                                                         | `FrameSupply`; `PartKept`, `KeyAtEnd`                                                                         | `CacheSound`; guards `whole`, `keyAtStart`; undo finds the old frame                                         | layer cache not modelled                                                                                                                                                                                |
| FR2.4 ready ahead           | DP2.4     | the window                                                                           | PR #2386 `FrameWindow`, `PausedRead` (not merged)                                                             | `play`, `tick`, `read` walk it; no rule of its own                                                           | **no rule here** that the window is filled; A1, A8 measure it                                                                                                                                           |
| FR2.5 baking                | DP2.5     | `CacheSound` across an edit                                                          | `FrameSupply` `Bake*`                                                                                         | `bake`, `baked`, `stop`                                                                                      | that a bake eventually finishes is promised to nobody (`later`)                                                                                                                                         |
| FR2.6 across close and open | DP2.6     | `DiskSound`, `AckIsReal`                                                             | `FrameSupply`; `AnyAnswer`, `Unchecked`, `InPlace`; `formal/frame-disk`                                       | `DiskSound`, `AckIsReal`; guards `receipt`, `verify`, `atomic`                                               | —                                                                                                                                                                                                       |
| FR4.3 exact footage         | DP4.3     | `ExportExact`, `ExportSharp`                                                         | `FrameSupply`; `PreviewFrame`; `Quality`; `BothWays`, `Unkeyed`; `formal/media`                               | `ExportExact`; guards `exportOwn`, `quality`                                                                 | —                                                                                                                                                                                                       |
| FR2.3 at the picked quality | DP2.3     | `ShownSharp`, `KeptSound`                                                            | `Quality`; `Unkeyed`, `StandInKept`                                                                           | `ShownSharp`; guard `quality`; `res`                                                                         | motion blur level and proxy use are in neither: quality is one value there                                                                                                                              |
| FR2.3 pages kept            | DP2.3     | a page's frames are the same drawn twice                                             | —                                                                                                             | —                                                                                                            | **no model, no monkey**: the sampled `html/unexact` check of §3.6 is the check, and is not built                                                                                                        |

## 10. Getting there

Each step leaves the product working. The first is other people's work in progress and is listed only because the
rest stands on it; nothing here changes its scope.

| Step | What                                                                                                                                                                                                                                                                                       | Closes                  | Issues and pull requests                                     |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------- | ------------------------------------------------------------ |
| 0    | The window, read epoch and write generation (native, no pages); claims for the memory files                                                                                                                                                                                                | F16 in part; F5 in part | PR #2386 (a draft), PR #2358 (merged); #2378, #2102          |
| 1    | **Tags** on page asks and answers, a limit and retries on an ask; "exact" worked out once and carried                                                                                                                                                                                      | F2, F7                  | #2385                                                        |
| 2    | **Whole**: frames with pages kept and filled when exact (native), pages kept by default under the rule of §3.6; the web baker refuses a frame not exact and keeps the key from the start                                                                                                   | F1, F4, F6, F24         | #2385, #2378 (A1–A3)                                         |
| 2a   | **Quality**: who drew a frame in the whole frame's name; the picked resolution reaching the engine, with stand-ins                                                                                                                                                                         | F15, F23                | #2385                                                        |
| 3    | **Receipt** on the web: the relay carries method and body; a write counts on a receipt                                                                                                                                                                                                     | F3, F19                 | #2378                                                        |
| 4    | **Members and counting**: every process has an entry, one counting rule, removal on exit, "gone" decided by what the system answers and "cannot tell" counted while fresh (§2.3)                                                                                                           | F5                      | #2102                                                        |
| 4a   | **The broker** ([§2.3a](#broker)), after step 4 and after step 3 of [shared-serve.md](./shared-serve.md#steps) (it runs in the serve, which must be found and be nobody's child): memory first, the files kept beside it; then cores, decoder places and the disk sweep, each its own step | D1                      | #2102 (its first text was a broker; to be rewritten to this) |
| 5    | **Giving back**: the idle tick and the system's signal; the unsaid holdings charged or bounded; bakes through the background queue with a class, paused for an export                                                                                                                      | F8, F9, F13             | #2379 (A5–A9)                                                |
| 5a   | **Windows** ([§2.7](#windows)): a stage's class from its window's state; the floor of one shown frame; the focus first; a minimised window kept and quiet; a closed one given back; holdings carry their project                                                                           | —                       | —                                                            |
| 6    | **Disk**: one pruner and one total for all of MOGA (§2.5: first a list of the projects' cache folders, then one folder), last use kept on a hit, the floor raised, half-written files swept, the page renderer's version in a page frame's name; browser storage order                     | F11, F12, F14           | #2380, #2105 (done for one project)                          |
| 7    | **Video memory and decoders**: per D2; places on macOS, admission for libav and NVDEC; cores in the entry                                                                                                                                                                                  | F10, F18                | #2104                                                        |
| 8    | **The record**: FR18, FR2.1–2.6, FR4.3 into `design/axioms.json`, files moved, `resources.md` and the documents of F21 brought up to date; `Layers` named in the classes                                                                                                                   | F21                     | #2100, #2091, #2094                                          |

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

**A window not being looked at.** No maker's manual was found that says what a minimised editor does with its
preview; what is documented is about work in the background. Final Cut Pro renders in the background only after
the person has been idle for a set time
([Playback settings](https://support.apple.com/guide/final-cut-pro/ver717f3ca3/mac)); After Effects hands a render
to Media Encoder or `aerender`, another process, so that work goes on
([Adobe](https://helpx.adobe.com/after-effects/using/automated-rendering-network-rendering.html)). From users, not
from the maker: Premiere Pro by default pauses Media Encoder's queue while it plays
([forum](https://community.adobe.com/questions-506/media-encoder-pauses-itself-when-premiere-pro-is-playing-macos-998390)),
and it frees memory when the person switches away, so that coming back waits some seconds, **reported as a bug**
([forum](https://community.adobe.com/bug-reports-728/bug-premier-pro-clears-ram-when-i-press-alt-tab-and-playback-is-paused-1330361)).
What [§2.7](#windows) takes from this: an export is its own process; who is in front comes first by a stated rule;
and what was read is not thrown away on leaving, only made takeable.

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

**A file per process, read by all, has no documented precedent.** It is the broker without the process, and D1
takes the broker for the long run ([§2.3a](#broker)): one place for the rule (today Node and Rust count
differently, F5), an ask to give back that is sent and not waited to be read, and one process that can later keep
cores, decoder places and the disk sweep. The evidence is thin all the same: of the products surveyed only Adobe's
documents a broker, so it is chosen because MOGA is many processes, not because everyone does it. What a member
writes in its file meanwhile should be what Adobe's members register (least, most, now, priority), which is one
field more than today's entry (the least it can run on), so the file's fields are the `hello`'s. And the backstop
both open editors and Chromium use belongs in it either way: **a process also measures itself** (EffectCraft reads its own footprint every 250 ms and trims at
95 %), which is the one thing that catches what is in no account (F9), and listens to the system (§5).

Sources: [After Effects memory and storage](https://helpx.adobe.com/after-effects/using/memory-storage1.html) ·
[Chromium memory pressure listener](https://github.com/chromium/chromium/blob/130.0.6723.0/base/memory/memory_pressure_listener.h) ·
[Windows memory resource notification](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-creatememoryresourcenotification) ·
[macOS memory pressure source](https://developer.apple.com/documentation/dispatch/dispatch_source_type_memorypressure) ·
[Linux pressure stall information](https://docs.kernel.org/accounting/psi.html) ·
EffectCraft `crates/render/src/memory.rs`.
