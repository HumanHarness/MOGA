# Resources: one account and one set of priorities

Date: 2026-12-19 · Status: the classes, the accounts that exist, the lint (#2101), a project's cache total (#2105) and the device's memory budget for Node processes (#2102) are accepted; the native process's share, shared cores and video memory are the plan below (#2100)

Memory, cores, video memory, the hardware decoder and cache disk are taken from an account and ranked by one set of
priority classes. No part sizes itself from the whole machine, so two parts running at once never each count on all
of it, and a new feature cannot bring a budget of its own. The survey this follows (`feature/wgpu` at dcda311) is
linked from #2100.

## 1. Priority classes

<a id="classes"></a>
_Accepted._

| Class    | Means                                                                                       | Today                                                                                                         |
| -------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `now`    | what a person waits on this moment: the frame the playhead shows, the UI answering          | the drawing thread, `Due::Now`                                                                                |
| `ahead`  | what playback needs next: on-screen clips' next frames, read-ahead, the pages shown         | `Due::OnScreen`, `Due::Coming`, `AHEAD_BYTES`                                                                 |
| `asked`  | a job a person started and waits for: an export, a transcription, a proxy playback waits on | proxy rank 0 and 1, render jobs, transcription                                                                |
| `later`  | work for later: baking ahead, covers, filling a frame cache, proxies nobody waits on        | `studio/background.ts`, the frame caches, a transcription's second reader and kept model, a preview's denoise |
| `upkeep` | sweeps, indexing, sync uploads                                                              | cache sweeps, cloud transfers                                                                                 |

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
_Accepted (#2105)._

A project's caches keep within one total, 15 % of the disk, 8–80 GiB (`MOGA_CACHE_TOTAL_MB`), beside each one's own
share (`ops/disk-budget.ts`). Each sweep counts what its cache holds (`noteHeld`), and each cache's budget is its own
share or what the total leaves once the caches kept before it take theirs (`within`), never under 256 MiB. The order
(`KEEP_ORDER`) keeps what is dearest to make again and what playback reads: footage stills and proxies, the preview's
baked frames, pages' frames (`ahead`), then the frames renders painted, the covers and the timeline's stills (`later`), which give back first.
The engine is handed its pages' budget from there on the command line (`pageCacheArgs`); `PAGE_BUDGET` in `moga-gpu`
is only the default for a run by hand. What a cache holds is counted in the process that swept it; another process's
sweep counts its own, and each counts again from the disk as it sweeps.

<a id="disk-device"></a>
**Every project together (#2380).** The total is one figure for all the projects on a volume. Each project a MOGA
process opens is put on a list in the MOGA home (`<home>/caches/<hash>.json`, its `out/` folder), and
`moga serve` sweeps them all two minutes after it starts and every half hour after (`ops/cache-sweep.ts`), as `upkeep`:
past the total, files go from the end of `KEEP_ORDER`, in each kind the one used longest ago whichever project's, down
to nine tenths. Nothing used in the last five minutes goes, and each is looked at again just before it would. One process
sweeps at a time; the lock of one that ended is taken over. Between two sweeps each project still keeps its own caches
under the total, so several filled at once can pass it until the next.

<a id="baked-folder"></a>
**A film longer than its folder (#3242).** The preview's whole frames (`out/baked/engine/`) have 5 % of the disk, 2–16 GiB,
as the frames renders painted have; before 2027-01 2 GiB whatever the disk. A film is played from its start again and
again, so the frames used longest ago are the next to play. Letting those go, a film a little longer than the folder
found none of itself there: on a 6 GB laptop card 12,436 of 12,438 frames were drawn again in the second play, which took
257 s for 207 s of film. So the folder (`ops/baked-folder.ts`) does not let go of a frame used in the last five minutes,
unless it was used only before the film's last edit (the stage says when that was, `x-moga-since`), and refuses the new
one instead. From the second play on only what does not fit is drawn (`BakedFolder.tla`; `UsedLongestAgo`,
`OldEditStays`). In a browser tab no one says when the film was edited and the order of use alone counts.
The folder is counted in the process that writes it, and its names read again every half minute for what others did.

**Room kept free.** 5 % of the volume, 2–10 GiB, stays free (`freeFloor`, `MOGA_DISK_FREE_MB`). A preview's frame that
would take it is not written, by Node or by the engine (`engine/src/disk_room.rs`), and stays in memory; the sweep
keeps the caches at nine tenths of what the volume can hold above that room, so new frames always find some. What a person waits on is written all the same: a render's
painted frames, a clip's stills and proxies, covers. A write looks, then writes, so writers at the same moment can pass
the floor by what each was writing.

## 5. One memory budget for the device

<a id="device"></a>
_Accepted for MOGA's Node processes and the Studio's native process (#2102). TSX draws and kept engines also report their holdings._

The budget in `ops/memory.ts` is the device's, but each process kept a pool of all of it: the Studio's server, each
agent's MCP server and the command line each counted on the whole. Each process now says what it holds in the MOGA
home, one file a process (`<home>/memory/<pid>.json`: `pid`, `mib`, `what`, `at`; `ops/memory-ledger.ts`), written
whole whenever what it holds changes and removed as it exits, and its pool is the budget less what the other live
processes hold (display and core counts cache this for one second). A file whose process is gone is removed by whoever reads it next; display
and core counts omit reports older than six hours.

Node borrowers and the native account publish an immutable `<pid>.<MiB>.<nonce>.claim` before
validating an increase. Node uses UUIDs. A nonce starting with `e-` identifies an engine grant and
`a-` a window grant. The window reserve applies once across the sum of all windows. A validator
reads the directory twice. A set that changed, or a report that went as it was read, is read again at once, up to
eight times, with the claim still published: other processes coming and going is ordinary traffic. A set that never
settles or an unreadable live report refuses growth and leaves what is granted alone. Two contenders
can both withdraw. After release the next request can retry. The native worker polls off the drawing
thread, lowers its local allowance before unlinking and returns idle increments. A drawing thread
only updates local atomics. Existing work can outlive a cap reduction.

JSON reports name the exact files they cover. Read each marker once, then add any firm usage
beyond matching markers, including at least the reported `uncovered` portion. A forced charge
keeps its uncovered bytes until drop, even if a later grant could pay for it. A prepaid child
uses its caller's permit. A required frame and the places past the pool can still exceed admission. This is a bound
on cooperating grants at one fixed cap and one local home, not a bound on RSS.

A dead process's markers and its report are removed on the next scan, by Node and the engine alike. A stale timestamp alone never frees a
live owner's grant. An inaccessible PID or a reused PID can conservatively keep room unavailable.
A native worker that cannot read the directory itself (an I/O error, not a changing one) can retain at most 64 MiB of
its existing allowance and cannot grow. A Node process that cannot write the MOGA home (a read-only or full disk)
counts by itself, against what it can still read of the others, and holds the places past the pool by itself: refusing
every media step there would report a full memory that is not full, and MOGA ran on such homes before there was an
account. The cost is that the other processes do not see what it holds.

<a id="window-grant"></a>
**The window's grant.** While nobody waits the window's frame cache may take the whole pool, in grants of at most
256 MiB, since one goes back whole. A grant counts in full until its marker goes, even where the frames in it are kept
for later, so a process refused room says that it waits: it writes `<pid>.want`, which the window looks for every
250 ms. The window then leaves 2 GiB unclaimed, or a quarter of a smaller budget: a few encoders or engines. The room stays 10 seconds after the last request, so work that comes in a row does not empty and fill the
cache each time. A pool of 2 GiB or less (a 4 GB machine) leaves its quarter at all times: the places past the pool
weigh most there, and a full cache beside them would pass the memory the machine has. An engine that has less than its
least grant (128 MiB) asks the same way. A process that waits reads the account while the window is giving grants back,
so a reading can catch it moving: such a reading is made again, and one that never settles counts as still short. It once
counted as nothing held, which ended the wait early and left a whole export with fewer pages.
Work that asks nobody for room (kept only in case, or with a place of its own) reads what is granted before it claims:
the window makes room for any claim it sees, and one that looked in that moment gave up frames to a background job.

Memory goes back in one order: the budget goes down, the frames and layers go, and the marker goes at least one read
later. The GPU frees a texture only once it has finished with it. The window gives it that time, one or two reads of
100 ms with a poll of the device in between, and does **not** check that it has: a GPU that takes longer still holds
the memory when another process may take it. The account's own thread does all this while something is owed. It asks for
a draw as well but waits for none, since the system draws no window that is minimised or covered. A callback that
panics, as the poll of a lost device does, is called no more, and the account goes on. A preview that stopped filling
for want of room, or found none for the frame it rests on, looks once a second whether its budget grew, and goes on.
`formal/device-memory/Window.tla` checks that every job is served and that the cache then fills the pool; without the
request no job is. It returns a grant only once the GPU has finished, which the code assumes after that time; returned
sooner, the memory in use passes what is granted.
An unconnected process starts without shared permits. Older JSON reports without coverage count
in full alongside markers. Old readers that ignore claims cannot provide mutual exclusion. Upgrade
all participants together. A kept engine must acknowledge protocol 1 when loading a composition.

Any process may write a holding in the JSON format. The Studio's native process, the window the preview plays in, says
what the engine's ledger holds (`engine/src/memory/device.rs`; the preview's frames and the extensions' views beside
them) as `"what": "window"`, and sizes that ledger to the budget less what the others hold. The Studio hands it the
budget (`memory` on the preview, from the server's `memory` operation) only when its server runs on the same computer.
Two fields keep the classes across processes:

- `later`: what a holding keeps for later work (the engine's `Later` and `Upkeep` classes), which it gives back when
  asked. Reports discount this portion. A grant remains reserved until its marker goes away. Once that job holds the memory, the window's budget shrinks and its later holders shed:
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
0.25 GiB) rather than refused. A job that waits writes `<pid>.want` beside the claims until it stops waiting, and any
other refused borrowing writes it for three seconds, so what retries by itself is heard too, and the window leaves room
(above). Upkeep asks for nothing. The file grants nothing. A process borrows for the children it starts (an extension's guest process, ffmpeg, the
speech process). The Node entry reports budget reservations. Resident memory can differ.

<a id="memory-queue"></a>
**Who gets what comes free.** The `.want` file also says how much each caller waits for, how pressing it is and since
when, and that is one queue for the device's processes. A borrowing leaves room for all that is before it: what is more
pressing, and what is as pressing and waits longer. Before there was a queue, each took what it found as it looked, so
a job of 1 GiB waited out its five seconds and failed while short ffmpeg runs came and went beside it, though their
memory came free many times. Only a caller that goes on trying has a place (ffmpeg's wait), from its first refusal until it stops: one that was refused and left would hold the others up for nothing. So
would one larger than the whole pool, which nobody waits for, and one whose process died, whose file goes with the next
read of the account. A job that holds memory and needs more may stand behind one that waits for that very memory; the
places past the pool keep it going. The grants of the engines and of the preview's window do not go by the queue: the window leaves its
landing room, as above. `formal/device-memory/Waiting.tla`. This is the queue of a device without a broker: while one
runs it serves its clients in the same order from its own book, and does not read this queue, so a process that knows
only the files has no place before the broker's clients.

FFmpeg and ffprobe have no MOGA ledger interface. For independent media work the parent claims
512 MiB for FFmpeg or 102 MiB for ffprobe through holdMemory before starting the child.

<a id="media-place"></a>
When the pool has no room, the device has one place for an FFmpeg and one for an ffprobe past it (`reservePlace`,
claims whose nonce starts with `d-` and `c-`). A 4 GB machine's pool is smaller than one
FFmpeg, and a device short of free memory grants nothing, yet both encoded before. The ffprobe has its own, so facts
are still read beside a long encode. Background runs share one more place (`b-`), whichever of the two they are: the
system may leave them without a core for minutes, and what a person asked for never waits on them. An export that keeps
its FFmpeg from start to end (`holdFfmpeg`) has one too (`1-`), so a still or a contact sheet asked for meanwhile does not
wait for the film. The most this takes past the budget is 614 MiB, 512 more while such an export runs and 512 more while a
background run has its place, about 1.6 GiB at worst. An asynchronous FFmpeg waits for room or a place up to its stall limit, 60 seconds by
default, and can be stopped meanwhile. A synchronous call holds up its thread, so it waits at
most two seconds and not at all for a place its own process holds. After that it is refused before spawn with a
retryable `media/memory`, which is never kept as a fact about the file. An export keeps its encoder's reservation until
its sound is written (`holdFfmpeg`), and one whose sound is written by a separate FFmpeg takes that memory before it
draws, so a drawn film is never thrown away at the last step. A synchronous return or throw, a failed start or the child's close
returns the claim. An error event alone can mean a failed kill, so it does not release the claim. Version checks do no media work. Proxy, clip still, waveform and speech jobs
already include their decoders in the job reservation. The speech process and each extra reader use
their existing places, including the parent’s reservation for the idle process between files.
One prepaid decoder can run at a time per job scope. Nested calls share that place and overlapping
decoders need separate claims. A proxy waits for the pool like any job, but not for
memory other programs hold: with the device short of free memory (`deviceShort`) and nothing else running, one goes on in the background place.
Reading what many files hold ends at the first file there is no memory for, and those left have no length until they are asked for again
(`readAhead`, `knownMedia`). After the queue's other checks, an asked holdPlace request can proceed
on refusal only when it is neither a proxy nor an extra reader and no non-later job is running locally.
Later requests have their own admission path. This fallback reports its estimate through reserveChild,
reducing local and peer room once without claiming a permit. It can exceed the device budget.

TSX draws, kept sessions and sound mixes (`--mix`, #3043) run
`moga-gpu --memory-budget <pool bytes> <window bytes>`. The parent leaves the window share out of the pool
and books no memory for these draws. When the pool changes, the next request replaces an idle engine.
The engine reports its own charges as `engine` and deducts the other
processes’ firm holdings as Node does, keeping its existing read-ahead ceiling. `moga-play`, the playback bench a
person starts by hand, has no parent to give it a share: it takes that ceiling (1 GiB) whatever the others hold, so its
figures do not move with what else runs, and says so, so the others size themselves to what is left. The page server
(`moga-gpu --pages`) takes the same `--memory-budget` and counts the pictures it holds for the preview as shown, and the
copies waiting to be written to disk as kept for later; what Chromium's own processes take is not counted. The native ledgers
are never asked to give back directly: each sees the budget it has left shrink, and its lower classes shed (§5, `later`).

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

<a id="export-places"></a>
An export takes one of the two places too (`holdRenderPlace`, #3028), in turn with the other `asked` jobs, so a
transcription asked while exports run waits at most for those running or asked before it, and starts beside a lone
export at once. It holds no memory there (the engine counts its own) and never waits for the Studio's drawing, so an
export alone starts as before. A proxy nobody waits on yet, an extra reader and `later` work still wait while one runs.
In the sandbox (4 threads) an export took 11.7 and 12.1 s alone and 13.6 s with a transcription beside it; the model
is `formal/job-places/` (`pnpm verify:job-places`).

## 6. What is left

<a id="plan"></a>
_Planned; each is a sub-issue of #2100._

- **Other children in the device budget** (#2102). Check native FFmpeg launches separately from Node. Check the Studio, an export and two MCP servers together.
- **Cores by priority** (#2103). The engine's `Turns` becomes the turns every worker kind takes (decoding, particles
  #2085, encoding, CPU colour conversion), and `ops/proxy-jobs.ts` the queue every heavy Node job joins (audio
  effects, long-audio extraction #2083, renders). One helper lowers a process or thread on both sides.
- **Video memory** (#2104): textures kept for later are bounded by the figure the system gives the process
  (`engine/src/memory/video.rs`, [frame-supply.md §2.6](./frame-supply.md#video-memory)). Still to come: leaving them
  out of the memory account where the GPU has its own memory, and places on macOS.
- **One folder for every project's caches** ([design](frame-supply.md#disk-total), D5a), with its size shown and a way to
  empty it.
