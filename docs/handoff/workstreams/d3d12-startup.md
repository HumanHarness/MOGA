# Handoff: D3D12 startup (MOGA #2262) and preview-error follow-up

Repo: HumanHarness/MOGA, base branch `feature/wgpu`.

## Done (merged into feature/wgpu)

- #2263 (5220c759): D3D12 compiles shaders with statically linked DXC (`wgpu` feature `static-dxc` for
  `cfg(all(windows, target_env = "msvc", not(target_arch = "aarch64")))` in engine/Cargo.toml). Fixes #2262 (closed).
  Root cause: FXC rejects ocio.wgsl's `picture_fs` (X3507 `curve_formula`, then X3511 unrolling `ocio_run`; minutes
  to compile even when rewritten). Verified on BEAR-PC (RTX 3090): engine and Windows Studio preview draw on D3D12;
  Studio first frame 2.6–5.5 s, UI responsive; Studio binary +22 MB, moga-gpu.exe 22→44 MB.
- #2271: fixed feature/wgpu tsc break in test/tsx-ops-monkey.test.ts (duplicate #2274 closed).

## In progress: PR #2285 (draft)

- Branch `claude/preview-init-errors-1797744176`, head 203735c1, pushed.
- What: `Renderer::checked(device, queue, format) -> Result<Renderer, Refused>` (engine/src/gpu.rs, error scopes
  around `with_output`); native stage (studio/ext/moga-native/src/stage.rs) uses it, logs a refusal, emits the
  `error` event (and again instead of `loaded` per load), clears the view. Tests:
  `gpu::tests::a_renderer_draws_on_every_backend_this_machine_has`, `gpu::tests::checked_returns_what_the_device_refused`
  (both pass on Linux). moga-native gained `pollster = "1"`.
- CI: the `risk` job failed only because labels were added after opening; it was re-run once. Check the rest.
- Next steps:
  1. BEAR-PC verification (was just started via Remote Control; may or may not have finished — look for
     `D:\code\moga-preview-errors-shots\` and a worktree `D:\code\moga-preview-errors`):
     - `cargo test --release --lib a_renderer_draws_on_every_backend_this_machine_has -- --nocapture` in engine:
       Vulkan and DX12 should both draw; with `$env:WGPU_DX12_COMPILER="fxc"` it must FAIL naming DX12.
     - Windows Studio (`nsh test --target windows --release`, see docs/dev commands), with `WGPU_DX12_COMPILER=fxc`
       to force a refusal: before (feature/wgpu) blank preview; after shows "the GPU could not set up the preview: …"
       once per load. Light + dark screenshots of both, plus after without the env var drawing normally.
     - Gotcha: `WGPU_DX12_COMPILER` is NOT read by the new test (`InstanceDescriptor::new_without_display_handle()`,
       not `..._from_env()`) nor by nsh's GPU-view device. To force FXC, remove the `static-dxc` wgpu line from
       engine/Cargo.toml in a local, uncommitted worktree (the Remote Control session on BEAR-PC was doing this, queued
       behind the #2284 marker taken 14:27 JST).
  2. Post results as a PR comment; per project rules add before/after light+dark shots to the thread's artifact.
  3. Mark ready, merge (squash) when CI green + BEAR-PC passes (the person approved merging when CI + real-device
     pass). Close nothing else.
- BEAR-PC: respect `BEAR-PC-BUSY` marker (D:\code or %USERPROFILE%); create your own and remove it after.
  Other threads use the PC (audio export, #2279/#2280 tasks).

## Follow-ups handed elsewhere

- #2279: moga-gpu lingers minutes after exit code 0 on Windows (worse on D3D12). Separate thread.
- #2280: shaders.tsx pixel diffs D3D12 vs Vulkan = fract-based noise hash in Dissolve/FilmGrain/Glitch (15 files);
  integer hash fixes it but changes noise pattern; the #2280 task asks the person.
- Not filed: Windows ARM has no static DXC (falls back to FXC, still fails); no Windows CI runner, so D3D12 tests only
  run on Windows machines; ACES 1.3 inverse gamut compression GPU vs CPU off by 1.04e-3 (pre-existing,
  `programs_tests::every_built_in_transform_lands_on_the_gpu_where_it_does_on_the_cpu` fails on BEAR-PC).

## Update (05:5x UTC)

- BEAR-PC check of #2285 PASSED (Studio before blank / after shows the reason, one toast, UI responsive; tests pass on
  Vulkan+DX12 and fail with FXC as intended). Shots + test outputs: `D:\code\moga-preview-errors-shots\`
  (before-refused-light/dark, after-refused-light/dark, after-normal-light).
- Pushed b7e050f0: each new load clears the refusal so Retry re-tries the renderer. PR marked ready.
- Remaining: merge #2285 (squash) once CI is green on b7e050f0; add the shots to the thread artifact. Optional
  polish: show a short localized line in the preview and keep wgpu's raw text for "copy diagnostics".

## Final

- #2285 merged into feature/wgpu (squash). Nothing in this thread remains open. Not verified on a device: the
  Retry-recovers commit (b7e050f0), only reasoned from the code. Optional polish noted above.
