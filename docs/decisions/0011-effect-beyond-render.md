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
2. Every other DP stays without it, **DP1** (the kernel, project files and history) and the Studio's UI included.
   A module there calls an Effect module through a promise (an `AbortSignal` to stop it), as since 0005.
3. Inside those DPs, new code that spawns a process, opens a socket, transfers bytes or retries is an Effect
   program: `acquireRelease` for the process or connection, `forEach({ concurrency })`, `timeout`, `Schedule`,
   tagged errors. Existing code moves when it is changed for one of these faults, not all at once.
4. Code that runs in the Hub's Worker (`hub/`) is in DP16 and DP17 too. It may use Effect, but a Durable Object
   answers one message at a time (sync.md), and Effect does not change that.

## Consequences

- Two styles stay, but the line follows the work: Effect where something can hang or must be cleaned up, plain
  code for pure computation and the UI.
- The live-sync state machine keeps its TLA+ model (`formal/sync`): moving its transport to Effect must keep each
  modeled step one step, and `pnpm verify:sync` still has to pass.
