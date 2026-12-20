# Handoff: colour space, real-footage check (#1380) and per-colour-space benchmark (#1379)

Repo HumanHarness/MOGA, base `feature/wgpu`. Everything is pushed, and nothing is left uncommitted.

## PR #1389: check colour on real footage and fix four decode faults it found (Closes #1380)

- Branch `claude/project-thread-urfih6-colour-bench`, head 5bc60cc8. Draft, CI green, mergeable (clean).
- New: `engine/footage-check.ts` and `engine/colour-formulas.ts` (shared with `colour-check.ts`).
- Footage: Netflix Open Content, CC BY 4.0, fetched on demand and pinned by SHA-256.
  - Sol Levante, HDR10 ProRes 4444 XQ master and its SDR master.
  - El Fuente, 10-bit camera original.
- Fixes:
  - `apple.rs`: ProRes 4444 HDR is now read as 16-bit 4:4:4 planes, not BGRA.
  - `ffmpeg.rs`: swscale gets `accurate_rnd+full_chroma_int`, and WIDEST goes from 3840 to 4096.
  - `libav.rs`: it builds again (the light-level structs are written out), and it uses the frame's own matrix and range.
  - `ops/references.ts`: stills are capped at 4096.
- Verified:
  - Linux, with the ffmpeg process and with libav: all pass, with identical figures.
  - Mac mini, AVFoundation: all pass, 47–57 dB against ffmpeg.
- **Left:**
  1. Run `node engine/footage-check.ts` on BEAR-PC (Media Foundation). It needs ffmpeg with zimg. The S3 download can be slow, so fetch in parallel ranges and verify the SHA-256.
  2. Fix any "decoded by mediafoundation" failure, add the Windows result to the PR body and to `docs/decisions/colour.md` "Real footage", then mark the PR ready.

## PR #1442: benchmark the engine per colour space (Closes #1379)

- Branch `claude/project-thread-urfih6-colour-speed`, head 1c4dbccf. Draft, stacked on #1389: it contains #1389's commits, so merge #1389 first.
- Contents:
  - `scripts/bench-colour.ts` (`pnpm bench:colour`).
  - `bench/colour/linux-lavapipe.json` and `bench/colour/mac-mini-m2pro.json`.
  - `bench/colour/README.md`, with tables and findings.
- **Left:**
  1. On BEAR-PC, run `node scripts/bench-colour.ts --out bench/colour/bear-pc.json` on that branch, keeping the machine idle.
  2. Commit the JSON, fill in the README's "Windows, BEAR-PC" column and add any findings, then mark the PR ready.

## State on devices

- **Mac mini:** worktree `~/code/MOGA-colour-speed` (clean, can be removed with `git -C ~/code/moga worktree remove ~/code/MOGA-colour-speed`). The footage cache is in `$TMPDIR/moga-footage`.
- **BEAR-PC:** a run had started and was stopped for this handoff, so its state is unknown. Check `D:\code` for a `MOGA-colour` worktree and a `%TEMP%\moga-footage` cache.

## Post-1.0 issues opened (not started)

- #1381: override a clip's colour space.
- #1382: camera log curves.
- #1383: Dolby Vision by profile.
