# Resources: one account and one set of priorities

Date: 2026-12-19 · Status: the classes, the accounts that exist, the lint (#2101) and a project's cache total (#2105) are accepted; one account across processes, shared cores and video memory are the plan below (#2100)

Memory, cores, video memory, the hardware decoder and cache disk are taken from an account and ranked by one set of
priority classes. No part sizes itself from the whole machine, so two parts running at once never each count on all
of it, and a new feature cannot bring a budget of its own. The survey this follows (`feature/wgpu` at dcda311) is
linked from #2100.

## 1. Priority classes

<a id="classes"></a>
_Accepted._

| Class    | Means                                                                                       | Today                                          |
| -------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `now`    | what a person waits on this moment: the frame the playhead shows, the UI answering          | the drawing thread, `Due::Now`                 |
| `ahead`  | what playback needs next: on-screen clips' next frames, read-ahead, the pages shown         | `Due::OnScreen`, `Due::Coming`, `AHEAD_BYTES`  |
| `asked`  | a job a person started and waits for: an export, a transcription, a proxy playback waits on | proxy rank 0 and 1, render jobs, transcription |
| `later`  | work for later: baking ahead, covers, filling a frame cache, proxies nobody waits on        | `studio/background.ts`, the frame caches       |
| `upkeep` | sweeps, indexing, sync uploads                                                              | cache sweeps, cloud transfers                  |

A higher class may make a lower one give back (a cache lets go of its lowest class first, a job of a lower class
waits); a lower class never makes a higher one wait. Each place that ranks work today keeps its own words for now
(`Due`, a proxy's rank, `alongside`), mapped to these; a place that is changed moves to them.

## 2. The accounts

<a id="accounts"></a>
_Accepted for what exists; the rest is §4._

| Account  | Module                       | Lends                                                                                                           |
| -------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `memory` | `ops/memory-lease.ts`        | memory of one Node process: render pages, web bake stages, proxy jobs, transcription (`ops/memory.ts` sizes it) |
| `jobs`   | `ops/proxy-jobs.ts`          | a place in the heavy-job queue: proxies, transcription (`holdPlace`), ranked by what playback needs             |
| `disk`   | `ops/disk-budget.ts`         | each cache's share of the disk                                                                                  |
| `turns`  | `engine/src/media/ahead.rs`  | a turn to decode a frame, most pressing first (`Turns`), as many as the computer has cores                      |
| `places` | `engine/src/media/places.rs` | a clip's place on the hardware decoder, from video memory and the decoder's busy share                          |
| `cores`  | `engine/src/media/cpu.rs`    | threads below the drawing thread and kept off efficiency cores, and the decoding pool                           |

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
_Accepted (#2105)._

A project's caches keep within one total, 15 % of the disk, 8–80 GiB (`MOGA_CACHE_TOTAL_MB`), beside each one's own
share (`ops/disk-budget.ts`). Each sweep counts what its cache holds (`noteHeld`), and each cache's budget is its own
share or what the total leaves once the caches kept before it take theirs (`within`), never under 256 MiB. The order
(`KEEP_ORDER`) keeps what is dearest to make again and what playback reads: footage stills and proxies, the preview's
baked frames, pages' frames (`ahead`), then the frames renders painted and the covers (`later`), which give back first.
The engine is handed its pages' budget from there on the command line (`pageCacheArgs`); `PAGE_BUDGET` in `moga-gpu`
is only the default for a run by hand. What a cache holds is counted in the process that swept it; another process's
sweep counts its own, and each counts again from the disk as it sweeps.

## 5. What is left

<a id="plan"></a>
_Planned; each is a sub-issue of #2100._

- **One memory account across processes** (#2102). Today the pool is per Node process: the Studio's native process (the
  preview engine, CEF pages), each agent's MCP server and the engine processes each count on the whole budget. The
  process that owns `ops/memory.ts` keeps the device's account; the others ask it for a share, children get theirs on
  the command line. The engine's ledger (#2091) spends the preview's share by class; the frame caches (#2094, #2095)
  are born in it.
- **Cores by priority** (#2103). The engine's `Turns` becomes the turns every worker kind takes (decoding, particles
  #2085, encoding, CPU colour conversion), and `ops/proxy-jobs.ts` the queue every heavy Node job joins (audio
  effects, long-audio extraction #2083, renders). One helper lowers a process or thread on both sides.
- **Video memory** (#2104): textures kept past a frame, CEF's shared textures, OCIO's LUTs and the engine processes'
  own devices in one ledger, as hardware decoding already checks.
- **One disk total across projects** (#2105 leaves it): the total above is per project; the caches of every project
  on a disk together have none yet.
