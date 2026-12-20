# Handoff: MOGA 1.0 web version (thread "做 MOGA 1.0 网页端")

Repo: HumanHarness/MOGA, base branch `feature/wgpu`. Working branch: `claude/project-thread-ueglxc`. It holds no unmerged work: everything is merged.
The gap table to follow is section 10 of `docs/decisions/web.md`.

## Merged in this thread

- PR 1346, PR 1377: earlier web rows.
- PR 1387: project fonts (#1263; still open for a shipped colour emoji face).
- PR 1428: the web reads pictures, videos and sounds without ffmpeg (#1264, closed).
  - `ops/media-read.ts` is the desktop reader; `web/src/media-read.ts` is the tab's.
  - Test: `test/web-media-read.test.ts`, render list.
- PR 1438: the web draws TSX stills and exports with the engine's Wasm build in the tab (#1258, web part).
  - Code: `web/src/engine-draw.ts`, swapped in for `ops/engine-draw.ts` by `web/vite.config.ts` tabModules. The `enginePkg` plugin ships engine/pkg as `engine/<hash>/`.
  - Build: `scripts/engine-wasm.ts` builds the Wasm. UAT's deploy-uat build-web now runs it.
  - Test: `test/web-engine-draw.test.ts`, render list. Results: stills 64 dB vs moga-gpu, film 45.5 dB, half size 35.4 dB.

## Remaining 1.0 web issues (none started)

- #1258, rest:
  - native async `Backend::submit`
  - measure a GPU encoder on Chrome Windows/macOS
  - sound in TSX exports (desktop's engine route lacks it too)
  - `<Html>` layers in web exports: the kernel worker has no page; route drawPages to the page thread
- #1263: ship a colour emoji face.
- #1260 and #1267: blocked until web.md rows 17/18 (web preview through the engine). Engine-in-web-build, the prerequisite, is now done (PR 1438).
- #1278: moga-promo at 60 fps on the Mac mini. Claimed by this thread, not started.
- Mac checks (MacBook Air, HEVC, Safari): not started.

## Coordination

- The TSX-ops thread ("把 ops、MCP、CLI 和时间线切到 TSX") is doing the tab's convert-on-open.
- Their next PR changes runOp in `web/src/moga.ts` to load the TSX reader for every project op. That supersedes my `namesTsx` there: drop namesTsx on merge, and keep `renderer: new EngineRenderer(project)`.

## BEAR-PC (Windows) installer/portable check: still running, no report yet

- The Remote Control session for this thread on BEAR-PC (folder D:\code) was active.
- Instructions it was given:
  - Install Inno Setup 6.
  - Make a fresh worktree of origin/feature/wgpu and run `node scripts/studio-release.ts package` (no upload, publish, commit or push).
  - Test the installer: install, Start-menu launch, an Html page drawn, whether it needs admin, uninstall leftovers.
  - Run the portable zip from another folder.
  - Screenshots: D:\code\moga-installer-shot.png, D:\code\moga-portable-shot.png.
  - Report file names and sizes, remove the worktrees (including D:\code\moga-release-check), and restore the user's state.
- The result goes to the wgpu engine thread, which asked for it.
- First run, for reference: package OK, zip 366.5 MB, no installer (Inno Setup was missing). The Html preview 404'd on /engine/pkg; PRs 1392/1393 fixed it.

## How to verify

- `pnpm typecheck && pnpm lint && pnpm test` (2061 pass).
- Render tests run in the local `pnpm check`. They need Chromium and ffmpeg, plus engine/pkg and engine/target/release/moga-gpu for the engine test.
- Run one test alone with: `node --test test/web-engine-draw.test.ts` (MOGA_KEEP=1 keeps its pictures).
- Push runs the pre-push `pnpm check`, which takes about 15 min.
