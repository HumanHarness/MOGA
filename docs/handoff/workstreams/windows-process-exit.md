# Handoff: moga-gpu lingers on Windows after exiting (HumanHarness/MOGA#2279)

## State (2026-12-20, ~05:30 UTC)

- Nothing committed or pushed: no branch, no PR. Only investigation was started.
- Issue: https://github.com/HumanHarness/MOGA/issues/2279 — `moga-gpu --source fixture/source/media.tsx …` on BEAR-PC (RTX 3090)
  sometimes stays in the process table 2–165 s after it wrote every frame: exit code already 0, no threads left, but a wait
  on the process handle is not released; killing it does not help. Worse on D3D12 (2/12 runs >120 s), Vulkan up to 21 s,
  under heavy load (rustc at 1200% CPU).
- Code lives on `feature/wgpu` (not `main`): `engine/src/bin/moga-gpu.rs`. `main()` calls `run()`; the --source path creates
  `wgpu::Instance` (line ~571, `new_without_display_handle_from_env`, so `WGPU_BACKEND` picks the backend) and lets the
  Renderer/device/instance drop when `run()` returns. MOGA waits on it with `p.on('close')` in `ops/engine-session.ts:108`
  (close = exit + stdio EOF), so any linger delays export/stills.
- D3D12 startup needs PR #2263 (static DXC, branch `claude/project-thread-w3646q`, base `feature/wgpu`), open, to be merged once CI is green.
- A Remote Control session was started on BEAR-PC (D:\code) at 04:26 UTC with the plan below; it was stopped at wrap-up
  before reporting anything. It may have created a scratch worktree `D:\code\moga-2279` and possibly its own
  BEAR-PC-BUSY marker: check and remove a stale marker of ours before starting.

## Reading of the symptom

"Exit code set, 0 threads, handle not signalled, kill does nothing" points at kernel-side teardown after user mode is gone
(handle-table rundown closing dxgkrnl/driver objects that wait on GPU work, address-space teardown, or a filter driver such as
Defender's WdFilter process-exit callback), not at Rust code still running. Must be confirmed by measurement; not yet proven.

## Next steps (on BEAR-PC; respect the BEAR-PC-BUSY marker — no GPU runs while another task's marker exists)

1. Worktree from `origin/claude/project-thread-w3646q`, build moga-gpu release.
2. Harness (Python ctypes or PowerShell; NOT .NET WaitForExit with redirected output, which also waits for pipe EOF) recording per run:
   (a) stdout EOF / last line, (b) GetExitCodeProcess != 259, (c) WaitForSingleObject released, (d) Toolhelp thread count,
   HandleCount, private bytes, `\GPU Process Memory(pid_*)` and `\GPU Engine(pid_*)` counters, MsMpEng/System CPU during linger.
   ≥12 runs per backend, alternating `WGPU_BACKEND=dx12`/`vulkan`, with --out to a temp dir.
3. On a linger >15 s: elevated `wpr -start CPU -start GPU -filemode` … `wpr -stop linger.etl`; look at stacks in the linger window
   for dxgkrnl / nvlddmkm / ObKillProcess / MmCleanProcessAddressSpace / WdFilter. Read-only check of Defender status/exclusions.
4. A/B with a local patch (≥10 runs each): (1) `device.poll(wait_indefinitely)` then explicit drops of Renderer/queue/device/adapter/
   instance with eprinted timestamps; (2) `std::process::exit(0)` right after flushing output; (3) `TerminateProcess(GetCurrentProcess(),0)`.
   Tells whether time is in user-mode drops or after the last thread left.
5. Fix at the root found (not a retry/timeout), PR against `feature/wgpu`, title `engine: …`, fill `## Design record`.

## Constraints

- Project rules: pnpm for deps; no Explorer/`open` of folders; GPU tests directly on BEAR-PC, staggered with other tasks; nsh from the HumanHarness fork.
- Don't change Defender exclusions/drivers/registry without asking the user.
