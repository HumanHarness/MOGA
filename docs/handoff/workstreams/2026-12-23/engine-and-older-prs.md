# Handoff: engine work, older PRs and the push check

Target branch: `feature/wgpu`, called "trunk" below.

## Done in this round

| PR                                             | What                                                                                 | Merged as   |
| ---------------------------------------------- | ------------------------------------------------------------------------------------ | ----------- |
| https://github.com/HumanHarness/MOGA/pull/2455 | False CI failures (#2413, #2421); the web version could leave an old project in JSON | `4b9c38275` |
| https://github.com/HumanHarness/MOGA/pull/2473 | Every device the engine opens reserves less memory (part of #2403)                   | `0fbad4b31` |
| https://github.com/HumanHarness/MOGA/pull/2474 | The cloud sync test no longer writes into the checkout (#2390)                       | `736f0b68b` |
| https://github.com/HumanHarness/MOGA/pull/2415 | 100,000 particles; strings alone at the top of a TSX file are kept                   | `39e49419d` |

Left from these:

- `deploy-uat.yml` has to reach `main` too. Until then automatic deploys do not show the "Nothing deployed to UAT" warning, because GitHub runs them from the default branch.
- https://github.com/HumanHarness/MOGA/issues/2467: a frame with tens of thousands of passes is one submission, which Windows may end after 2 s. #2415 makes it easier to reach, so take this early.
- https://github.com/HumanHarness/MOGA/issues/2433: smaller particle follow-ups.
- https://github.com/HumanHarness/MOGA/issues/2472: `'use client';` is printed after the imports.

## #2471: blend modes, missing fonts, and a layer adjusted before it is displaced

https://github.com/HumanHarness/MOGA/pull/2471, branch `fix/blend-fonts-displace`. It replaces #2061, #2027 and #2026: close those three when it merges.

**State.** Merged on 23 December 2026.

**What is verified.** 96 films drawn with trunk and with the PR: only layers with a Grade, a Blur or a filter Shader before Displace changed, from blank to drawn. All 19 blend modes match their names, stored values and formulas, on the desktop and in the browser.

**Traps.**

- The generated group carries `effectPicture`. Without it, `elements_at` and `timeline` report an element that is not in the file. Do not replace it with `effectPass`, which means a drawn copy.
- Covers are kept under a key that does not hold the engine's version. A change that alters a cover's picture has to raise `cover-vN` in `ops/covers.ts`.

**Follow-ups.** The blend mode names are not translated in the Chinese Studio. `--check` looks at 24 frames at most, so a missing glyph shown only between them is not reported. A misspelled font name falls back to Noto Sans SC without a warning. `blending` and `cli_diagnostics` are not in CI's engine tests.

## #2034, #2036 and #2064

https://github.com/HumanHarness/MOGA/pull/2034 (grain; the owner wants the `<Noise>` effect kept), https://github.com/HumanHarness/MOGA/pull/2036, https://github.com/HumanHarness/MOGA/pull/2064.

**State.** The authors' newest patches are on the remote, merged with trunk `2de17877b`: #2034 `f42cf9856`, #2036 `197ba07a9`, #2064 `f5a2b0022`. All passed the full pre-push check. They conflict with trunk since #2471 was merged; merged versions `b6ff29998` (#2034), `1dc1ff8c0` (#2036) and `a6cbb8ef5` (#2064) are being pushed. #2034 and #2064 change the same line of `ci.yml`, so whichever merges second conflicts again. Nobody has reviewed these versions.

- **#2034:** one noise test fails on one machine: `tests/noise.rs:266: seed 5 size 1 pixel 231: 207 against 208.0` (tolerance 1.0), on an NVIDIA RTX 3060 Laptop under Linux, driver 595.112.07, with the default backend and with Vulkan. The cause is unknown. GitHub CI ran the same test on `f42cf9856` and it passed. The push check does not run it. Decide in the review whether this blocks the merge.
- **#2036:** `synced()` moved to `core/tsx-tree.ts`, because `core/sync-patch.ts` was over the limit of 800 lines. `test/format-wasm.test.ts` now drops the derived `shared` field with `synced()` before it compares the two readers.

**Left, in order.** 1) Review each new patch against the last review comment on its PR. 2) Compare the tree with the one the author gives. 3) Merge trunk. 4) Push through the full check. 5) Merge one at a time. #2064 needs the next free cache number.

**Traps.** The author posted new cumulative patches as PR comments on 2026-12-22: #2034 and #2036 at 16:50 UTC, #2064 at 17:01 UTC. Do not use the earlier ones.

## #2395: narrower push checks

**Goal.** Run only the affected tests for a change to standalone tests, and no renders for a change to benchmarks. Skip only what is proven unaffected; anything unknown still runs everything. Do not raise time limits, cut test rounds, change retries or drop checks.

**State.** Pushed at `23efbc7b735447d7159c98cd2bec05755313b81c`, draft https://github.com/HumanHarness/MOGA/pull/2483. The full pre-push check passed. Nobody has reviewed it.

It adds `scripts/check-scope.ts` and `test/check-scope.test.ts`, and changes `scripts/check.ts`, `scripts/tests.ts`, `test/lists/fast.txt` and `AGENTS.md`.

**What is verified.** The choice of steps was derived from the rules, not from real `pnpm check` runs. A cloud sync test change goes from 546 of 546 fast tests plus the key walk to 5 of 546 without it. No time saving was measured.

**Left.** Open the PR, independent review. Possible existing gap: a change to `ci.yml` alone skips the fast tests, although `test/scene-ci.test.ts` reads that file.

## #2373 and #2396: Windows

- https://github.com/HumanHarness/MOGA/issues/2373, branch `fix/windows-bench-2373`: benchmarks on Windows. Pushed at `f6870d7e30e2b6edb40452e3075b6bcce5848c16`, draft https://github.com/HumanHarness/MOGA/pull/2476. The full pre-push check passed: 3,886 tests, 0 failures, 1 skipped. Before the merge: independent review, CI, and on real Windows one `pnpm bench` run and the skipped process tree test.
- https://github.com/HumanHarness/MOGA/issues/2396, branch `fix/background-ffmpeg-priority-2396`: about half done. Not on the remote. It is committed on the owner's Linux machine and still has to pass the full pre-push check; the owner has the location. The rest is in [windows-wgpu.md](windows-wgpu.md).

## A possible hang in the engine library tests

Seen once, on a base without #2358, with 16 test threads on an NVIDIA GPU under Linux: the run sat idle for about an hour. About ten threads waited on a priority-inheritance mutex and one `h264_nvenc` ffmpeg child waited for input. A lock in the graphics driver is a guess. On trunk with 2 threads it does not hang. To settle it, run `cargo test --release --manifest-path engine/Cargo.toml --lib` with no thread limit under a timeout, at most twice; if it hangs, take `thread apply all bt` with gdb first. Do not change the repository's test settings because of this.

## The push check

- It runs `pnpm check`. Never use `--no-verify`. On a fresh checkout first run `pnpm install --frozen-lockfile`, `node scripts/format-wasm.ts` (makes `engine/format/dist`) and `node scripts/engine-wasm.ts` (makes `engine/pkg`). The check rebuilds the first by itself, not the second; without it, render tests and the UI budget fail.
- Leave cargo's output in the default folder. The check looks for `moga-gpu` there.
- One run took 11–20 minutes on a 16-thread, 30 GB Linux machine with a GPU while nothing else heavy ran.
- Tools of the passing runs: Node 26, pnpm, Rust with `wasm32-unknown-unknown`, a clang and llvm-ar that build for wasm32, ffmpeg 8.1, Java 17 with the TLA+ tools, Playwright's Chromium.
- Two engine library tests fail on that Linux machine and on trunk alike: machine fonts and the hardware HEVC encoder.
- Workflow files under `.github/workflows` need a credential with the `workflow` scope.
- **Patches in GitHub comments:** the rendered page changes some characters. Read the raw body with `gh api repos/HumanHarness/MOGA/issues/<n>/comments` and compare the resulting tree hash. If it differs, ask the author instead of repairing it by hand.
