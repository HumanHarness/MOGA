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

## Consequences

- Two styles stay, but the line follows the work: Effect where something can hang or must be cleaned up, plain
  code for pure computation and the UI.
- The live-sync state machine keeps its TLA+ model (`formal/sync`): moving its transport to Effect must keep each
  modeled step one step, and `pnpm verify:sync` still has to pass.
