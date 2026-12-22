# Resources: one account and one set of priorities

Date: 2026-12-19 · Status: the classes, the accounts that exist, the lint (#2101), a project's cache total (#2105) and the device's memory budget for Node processes (#2102) are accepted; the native process's share, shared cores and video memory are the plan below (#2100)

Memory, cores, video memory, the hardware decoder and cache disk are taken from an account and ranked by one set of
priority classes. No part sizes itself from the whole machine, so two parts running at once never each count on all
of it, and a new feature cannot bring a budget of its own. The survey this follows (`feature/wgpu` at dcda311) is
linked from #2100.

## 1. Priority classes

<a id="classes"></a>
_Accepted._

| Class    | Means                                                                                       | Today                                                                                    |
| -------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `now`    | what a person waits on this moment: the frame the playhead shows, the UI answering          | the drawing thread, `Due::Now`                                                           |
| `ahead`  | what playback needs next: on-screen clips' next frames, read-ahead, the pages shown         | `Due::OnScreen`, `Due::Coming`, `AHEAD_BYTES`                                            |
| `asked`  | a job a person started and waits for: an export, a transcription, a proxy playback waits on | proxy rank 0 and 1, render jobs, transcription                                           |
| `later`  | work for later: baking ahead, covers, filling a frame cache, proxies nobody waits on        | `studio/background.ts`, the frame caches, a transcription's second reader and kept model |
| `upkeep` | sweeps, indexing, sync uploads                                                              | cache sweeps, cloud transfers                                                            |

A higher class may make a lower one give back (a cache lets go of its lowest class first, a job of a lower class
waits); a lower class never makes a higher one wait. Each place that ranks work today keeps its own words for now
(`Due`, a proxy's rank, `alongside`), mapped to these; a place that is changed moves to them.

## 2. The accounts

<a id="accounts"></a>
_Accepted for what exists; the rest is §4._

| Account  | Module                       | Lends                                                                                                                                                |
| -------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `memory` | `ops/memory-lease.ts`        | memory of one Node process: render pages, web bake stages, proxy jobs, transcription (`ops/memory.ts` sizes it)                                      |
| `jobs`   | `ops/proxy-jobs.ts`          | a place in the heavy-job queue: proxies, transcription, its second reader (`extra`), timeline stills and waveforms (`holdPlace`), ranked by playback |
| `disk`   | `ops/disk-budget.ts`         | each cache's share of the disk                                                                                                                       |
| `turns`  | `engine/src/media/ahead.rs`  | a turn to decode a frame, most pressing first (`Turns`), as many as the computer has cores                                                           |
| `places` | `engine/src/media/places.rs` | a clip's place on the hardware decoder, from video memory and the decoder's busy share                                                               |
| `cores`  | `engine/src/media/cpu.rs`    | threads below the drawing thread and kept off efficiency cores, and the decoding pool                                                                |
| `ledger` | `engine/src/memory.rs`       | memory the engine's preview holds to play, by class, within the preview's share (#2091)                                                              |

## 3. The lint

<a id="lint"></a>
_Accepted (#2101)._

`sched/account` in the design lint (`scripts/sched-lint.ts`) reads the kernel, the Studio and the web version's
TypeScript and the engine's Rust (`engine/src`, `engine/format/src`, `studio/ext/moga-native/src`). Starting a worker or
a thread, reading the machine's cores or memory, making a semaphore or running more than one at a time, starting an
engine or ffmpeg process, and naming a budget happen in an account's module or under a note on the line or one of the
two above:

```ts
// sched: later via memory
const w = new Worker(source, { eval: true });
```

```rust
// sched: exempt waits on the engine's stdout and holds one line
std::thread::spawn(move || read_lines(out));
```

The note names the class and the account (`<class> via <account>`), or says why the use holds nothing worth counting
(`exempt <why>`). A note that names no class or account is an error. What was there before the rule is counted per
file in `design/sched.json` and may only go down (`pnpm design` lowers the counts), as `design/effects.json` does. When
no account fits, grow one (§4) rather than writing `exempt`.

The lint sees code; it cannot see that a thread, once started, stays within what it took. The engine's ledger (#2091)
and the cross-process test (§4) check that while it runs.

## 4. One total for a project's caches

<a id="disk"></a>
_Native cache limits (#2105, #2380)._

A MOGA home shares one cache total per device number (the file system's `stat.dev`), across Studio, CLI and MCP.
The limit is 15% of capacity, clamped to 8–80 GiB or set by `MOGA_CACHE_TOTAL_MB`. Leave 256 MiB of available
space for other writes, one minimum cache share. A reservation must fit both limits. On platforms that report
the same device for several mounts the mounts share a conservative limit. Separate homes do not coordinate.

Each volume has its own SQLite file in `cache-volumes/` in the MOGA home. A short immediate transaction records a
writer's reservation before it fills its temporary file. Publication transfers the reservation to the file while
holding that same lock. Failed and cancelled writes release the claim. After a crash, the next count drops a dead
PID's claim and counts any bytes still on disk. A reused PID can conservatively hold a claim longer. No lock is
held across decoding or an async wait. Each process keeps one connection open and commits to a write-ahead log, so
a commit waits for no disk flush and only an occasional checkpoint does. Flushing on every commit made writers on a
busy disk wait past the three-second limit and fail with `database is locked`. Power loss can drop the latest
records but leaves the file readable.

A census covers the six cache directories under each registered output directory. Register on first use.
Count a shared file once by device and inode. Existing files and partials count, with only the unwritten part of
a reservation added. File size is logical size. Free space comes from available blocks. Variable-size decoders
write scratch files before their exact size is known and check space again before publishing. Scratch can briefly
exceed the limit. The engine's independent page writer receives a budget at launch through `pageCacheArgs`.
It does not reserve individual files. Browser tabs keep their OPFS quota and tab budget and never open this database.

Keep footage and proxies first, then baked frames and pages, render frames, covers and strips. Under pressure the
account can reclaim only idle, single-link files published by that account in the exact cache folder with the same
identity. The per-cache sweeps still apply their own age and reader rules. Cross-project cleanup never recursively
deletes folders. It leaves older unregistered cache files and footage groups for their owning sweeps. When there
is no eligible victim, the new write can fail. The database is disposable while all writers are stopped. Removing
it loses ownership records and each project must register again.

Run `node formal/volume/check.mjs` and `node --import ./test/home.ts --test test/disk-volume.test.ts` for the
one-slot contention model and its independent-account counterexample, seed 2380, failures and process recovery.

## 5. One memory budget for the device

<a id="device"></a>
_Accepted for MOGA's Node processes and the Studio's native process (#2102); the engine's children are to come._

The budget in `ops/memory.ts` is the device's, but each process kept a pool of all of it: the Studio's server, each
agent's MCP server and the command line each counted on the whole. Each process now says what it holds in the MOGA
home, one file a process (`<home>/memory/<pid>.json`: `pid`, `mib`, `what`, `at`; `ops/memory-ledger.ts`), written
whole whenever what it holds changes and removed as it exits, and its pool is the budget less what the other live
processes hold (read at most once a second). A file whose process is gone is removed by whoever reads it next; one not
written for six hours counts for nothing. A job's first page is still always granted, so a full device slows work
down rather than stopping it.

Any process may write a holding in that format. The Studio's native process, the window the preview plays in, says
what the engine's ledger holds (`engine/src/memory/device.rs`; the preview's frames and the extensions' views beside
them) as `"what": "window"`, and sizes that ledger to the budget less what the others hold. The Studio hands it the
budget (`memory` on the preview, from the server's `memory` operation) only when its server runs on the same computer.
Two fields keep the classes across processes:

- `later`: what a holding keeps for later work (the engine's `Later` and `Upkeep` classes), which it gives back when
  asked. A pool counts only the rest of another process's holding, so a job a person started never waits on a frame
  cache filling for later. Once that job holds the memory, the window's budget shrinks and its later holders shed:
  giving back across processes happens through the budgets, with no message between them.
- the window: every Node pool already keeps `UI_GIB` of the budget for the Studio's window, so it counts what the
  window holds only past that (`countedMiB`).

### Borrowing by class

<a id="borrowing"></a>
_Accepted._

Work beside drawing borrows with `holdMemory(gib, { class, giveBack })` (`ops/memory-lease.ts`). When the pool cannot
hold a borrowing, holdings of a lower class that said how to give back are asked to (`giveBack`, once each, the lowest
class and the largest first); the borrowing is refused this time and tries again later. A `now` borrowing, what a
person's hand waits on (an extension panel opening), is granted from a small reserve past the pool (`NOW_RESERVE_GIB`,
0.25 GiB) rather than refused. A process borrows for the children it starts (an extension's guest process, ffmpeg, the
speech process): their memory is its holding in the device ledger, so no child writes one of its own. Another process
is never asked to give back directly: it sees the budget it has left shrink, and its lower classes shed (§5, `later`).

### Cores by share

<a id="cores"></a>
_Accepted (#2103)._

Priority keeps heavy work off the drawing thread, but cannot settle two jobs of one class: the system splits the cores
by runnable threads. On BEAR-PC (16 threads) an export's libx264, on 1.5 threads a core, took about 6.5 cores and left a
transcription beside it 2.4 of its 3.7, twice as slow, whether the encoder ran at normal priority or below normal with
the transcription. So the threads are counted (`ops/cores.ts`): an eighth of the cores, at least two, stays with the
drawing thread, the Studio and the system; the rest is split over the two places heavy work runs in at once, and a job
takes at most its share and what is free (always one). Each process says the threads its heavy work runs on in its
device holding (`cores`, §5), so a job in another process sizes to what is left. An export's software encoder takes its
share (`moga-gpu --threads`), a transcription four within its share for each reader. A job's threads are set as it
starts, so nothing moves a running job's threads; a share left for the second place means a job started later finds its
threads free whichever starts first.

## 6. What is left

<a id="plan"></a>
_Planned; each is a sub-issue of #2100._

- **The native process and the engine's children in the device budget** (#2102, after #2091): the Studio's native
  process writes its preview's holding (§5) from the engine's ledger, which spends by class; the frame caches (#2094,
  #2095) are born in it; `moga-gpu` and the other children are handed their share on the command line.
- **Cores by priority** (#2103). The engine's `Turns` becomes the turns every worker kind takes (decoding, particles
  #2085, encoding, CPU colour conversion), and `ops/proxy-jobs.ts` the queue every heavy Node job joins (audio
  effects, long-audio extraction #2083, renders). One helper lowers a process or thread on both sides.
- **Video memory** (#2104): textures kept past a frame, CEF's shared textures, OCIO's LUTs and the engine processes'
  own devices in one ledger, as hardware decoding already checks.
