# 0011 Effect where work must end: agents, cloud storage and live sync

Status: accepted. Widens 0005, which kept Effect in the render pipeline.

## Context

An audit of the code outside the render pipeline (2026-12-11) found the same faults in several places:

- A child process was spawned with no time and no way to stop it: ffmpeg for proxies, stills and sound, and
  `codex app-server`. One that hung stopped everything after it.
- Cloud transfers (`inParallel` in `ops/cloud.ts`) went on after the first failure and after the person cancelled,
  and a `fetch` had no time.
- Retries and backoff were written again in each place, each with its own constants.

These are what Effect is for: a resource released on success, failure and interruption, bounded concurrency, a
time on each wait, and retries as a `Schedule`. Writing them by hand in each module is how the faults came in.

## Decision

1. `effect` may be imported by **DP4** (render pipeline), **DP8** (agent engines), **DP16** (cloud storage) and
   **DP17** (live sync). `design/axioms.json` `packages.effect` lists them; `axiom/package-scope` enforces it.
2. Every other DP stays without it, the Studio's UI included. **DP1** (the kernel, project files and history) stays
   without it but for two modules named by path, its I/O: `ops/download.ts` (every download, resumed and checked)
   and `ops/hub.ts` (every request to the Hub). An entry of `packages` is a DP id or such a path. A module without it
   calls an Effect module through a promise (an `AbortSignal` to stop it), as since 0005.
3. Inside those DPs, new code that spawns a process, opens a socket, transfers bytes or retries is an Effect
   program: `acquireRelease` for the process or connection, `forEach({ concurrency })`, `timeout`, `Schedule`,
   tagged errors. Existing code moves when it is changed for one of these faults, not all at once.
4. Code that runs in the Hub's Worker (`hub/`) is in DP16 and DP17 too. It may use Effect, but a Durable Object
   answers one message at a time (sync.md), and Effect does not change that.

## Amended 2026-12-12: the kernel's downloads and Hub requests

The first version kept DP1 whole without Effect. Its downloads and Hub requests have the same faults (a Hub request
with no time, a third copy of retries and backoff), and VeReach asked for them to move as well. Only those two modules
are named: the rest of the kernel is pure computation and files, and stays as it is.

## Amended 2026-12-20: one line for every download, by urgency

Each caller limited its own downloads (a project's large media one at a time, a cloud open n at a time), so nothing
weighed one caller's against another's: a layer a person imported shared the line evenly with a large video coming in
behind it, or with Chromium. In `ops/download.ts` each download now says how much someone waits for it: `now` (a person
asked: 导入, opening a project, live sync), `soon` (on screen: a market preview), `later` (in the background: media
after their project). Only background downloads are held: at most `tuning.background` at once, and none while a more
urgent one is open, which pauses them; each keeps its part and goes on with a Range request once it ends. `now` and
`soon` share no cap here, because their callers bound their own (opening a project runs 48 requests at once), and one
shared cap of 4 made opening 224 small files at 150 ms latency take 8.8 s instead of 1 s. Paused is the `queued` status, never a failed try, so it does not use up
retries. The same file asked twice is one download, as urgent as the more urgent caller. This is the downloads' match
for the preview's foreground and background work (studio/background.ts).

## Consequences

- Two styles stay, but the line follows the work: Effect where something can hang or must be cleaned up, plain
  code for pure computation and the UI.
- The live-sync state machine keeps its TLA+ model (`formal/sync`): moving its transport to Effect must keep each
  modeled step one step, and `pnpm verify:sync` still has to pass.
