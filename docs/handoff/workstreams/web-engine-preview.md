# Handoff: 加快网页版引擎预览的打开和播放 (web engine preview: open & playback speed)

## Repo / branch

- Repo: HumanHarness/MOGA. Base branch for PRs: **feature/wgpu** (not main).
- Work branch: `claude/project-thread-kbxh2p`, 3 new commits on top of origin/feature/wgpu f876b950:
  1. `web: Decode and encode UTF-8 in the tab's Buffer with the browser's TextDecoder and TextEncoder`
     - new `web/src/node/buffer-utf8.ts` (patches buffer polyfill's `Buffer.prototype.toString` utf8 and `Buffer.from(string)`), imported first in `web/src/node/fs.ts`; test `test/web-buffer-utf8.test.ts` (added to `test/lists/fast.txt`).
     - Why: the polyfill decodes UTF-8 one code point at a time in JS; the in-tab MOGA server re-reading a 6.4 MB TSX spent ~1.2 s there on Mac. 6 MB decode: 122 ms → 4 ms.
  2. `preview: Start the engine page and its Wasm while a TSX tab's file is still read`
     - `studio/features/preview.tsx`: new `framed` = showing() || (TSX tab in front && tsxState().path); the frame/StageView mounts before read_tsx answers (skeleton instead of the empty "nothing open" state).
     - `runtime/engine-stage.ts`: `void boot()` before `hello`, so the Wasm is fetched/compiled immediately instead of at the first load.
     - Cloud measurement (/tmp/hp/poster, 6.4 MB TSX): read_tsx end → engine-source request 0.86–1.0 s → 0.37–0.39 s; Wasm now finished before read_tsx returns.
  3. `preview: Format` (oxfmt).
- PUSHED (pre-push full check passed). Draft PR: https://github.com/HumanHarness/MOGA/pull/2293 (base feature/wgpu).
- Gotcha: local engine/pkg can be stale after merging feature/wgpu; rebuild with `node scripts/engine-wasm.ts` before the pre-push hook, or test/web-engine-draw.test.ts fails with "frame 0 came 640×360, not 320×180".

## Tests run

- `node --test test/web-engine-stage.test.ts test/scene-ci.test.ts test/web-buffer-utf8.test.ts` → 14/14 pass; `pnpm typecheck` clean. Studio nsh UI tests not run locally (pre-push runs them).

## Open questions from the user (not yet answered)

User asked: does the big poster play correctly — frame rate, every frame drawn, and at 60 fps what is the per-frame time?

- Known so far (Mac mini M2 Pro, Chromium, Metal, at earlier commit 8f54ee1c): 30 fps poster plays ~30 fps; ui:heavy frame middle 6 ms, worst 9–10 ms.
- A Remote Control session on the Mac mini (folder /Users/doodlebear/code, work dir /Users/doodlebear/code/moga-heavy-2282.noindex) was asked to measure on origin/feature/wgpu with local-only instrumentation in `runtime/engine-serve.ts` play(): per-frame draw time p50/p90/p99/max, frames drawn vs expected, skipped frames, rAF/tick intervals; run A = poster 30 fps, run B = copy with fps={60}, run C = trace if B drops frames. Its report had not arrived. Re-run that measurement if no result.

## Next hill-climbing ideas (open speed)

- Remaining ~0.38 s between read_tsx answer and the engine `load`: the load waits for `tsxShown` (needs the tree). Could send the load with `tsxState().path` before the tree, but `loadRevision` (stage-page.ts) changes from '' to path@rev when the tree arrives → would reload; handle that and the change-during-open race (TLA formal/tsx-open, formal/stage).
- Engine source transfer through askApp is base64 (~0.2 s decode on Mac).
- JSON poster: one-time conversion on open ~2.7 s.
- Playback: depends on the Mac 60 fps numbers.

## Gotchas

- Measure open with `node /tmp/probe/open2.ts <project> <ABSOLUTE dist path>` (cloud scratch, lost with the container); build with `pnpm web:build`.
- Project rules: pnpm only; explain each optimization (what/why + before/after); GPU benchmarks on the user's machines without asking; no Finder/file-manager windows; nsh pinned to HumanHarness/nsh fork.
- Remaining #2236 scope after this: web stills/exports through the engine, delete web DOM stage, docs (web.md rows 17/18, gpu-engine.md). Issue #2242 also open.

## PR 2293 CI status (06:14Z)

- `risk` failed for a missing label; `risk:low` added.
- `evidence` fails: preview.tsx changed, so the PR needs light+dark Before/After screenshots (docs/agents/pr-visual-evidence.md, `pnpm evidence:publish`) of a TSX tab while its file is read (before: empty preview; after: loading skeleton). Also add them to the thread's artifact per project rule.
- Other CI jobs were still running at handoff.
