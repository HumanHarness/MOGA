# Handoff: shortcut presets and first-launch setup (thread "做快捷键预设和剪辑工具栏")

## Done and merged into `feature/wgpu` (HumanHarness/MOGA)

- PR 2181: keys scoped by composition kind (#2167), DaVinci/Premiere/AE presets.
- PR 2201: quick edits (#1890). PR 2216: timeline header tools (#2169). PR 2244: header trimmed to common tools, two-line tooltips.
- PR 2276: 剪映 (CapCut) and Final Cut Pro track presets, 剪映 is the default on track compositions, setup asks which editor you come from (`editor_chosen`, consent-gated).

## In progress (not merged, no PR yet)

Branch `claude/project-thread-biyz2w` on HumanHarness/MOGA, based on `feature/wgpu` after PR 2276.
Local commits (check `git log origin/feature/wgpu..origin/claude/project-thread-biyz2w`; the last may not have been pushed if the push was cut off):

1. `setup: Keep the conversation in both layouts, add the timeline layout, and show each editor's icon`
   - `studio/panels.tsx`: presets are `simple` (对话 + 预览) and `pro` (对话 + 预览 + 时间线: row[chat, col[preview, timeline]]). `preview` (仅预览) removed.
   - `studio/locales/preset.yml`: `preset.pro`, `preset.pro_body` (9 languages); `preset.preview*` removed.
   - `studio/features/setup.tsx` `EditorPick`: icon + name chips, selected one filled `bg-primary` (class switched by `editorNow()`, since `selected:bg-*` lost to the base bg). Icons in `studio/presets/editors/` (64 px webp from App Store listings for 剪映/FCP/Resolve; CC0 SVG Logos for Premiere/AE). MOGA uses `LogoMark`.
   - `studio/test/layout-pick.test.tsx` now checks the `pro` layout (timeline below preview, chat kept).
   - `ops/registry/guide-targets.json` regenerated.
2. `setup: Draw the layouts as sketches instead of screenshots` (user asked: no real screenshots, drawn mock-ups)
   - `Shot` in `setup.tsx` is now a View sketch (rail, chat pane, preview pane, timeline pane for `pro`); `studio/presets/simple-*.webp`, `pro-*.webp` deleted.
   - First pass: colours are faint (bg-primary/20–40, container tokens). Next: make the sketch read more clearly (stronger primary on the preview frame, visible clip colours), check light/dark screenshots.

## Next steps

1. Remote branch `claude/project-thread-biyz2w` is complete and passed the pre-push `pnpm check`: fd42bb7d (layouts + icons), f539019a (sketch), 6e22449b (sketch on theme spacing/radius). Nothing is left only in a patch; ignore `shortcut-presets-sketch.patch`.
2. Polish the sketch, take light/dark screenshots: seed `node scripts/studio-seed.ts --tracks`, `node cli/moga.ts serve --project <dir> --port 8790`, then from `studio/`: `nsh test --target web test/new-project.test.tsx` (screenshots `out/studio-nsh/new-project-editor-*.png`; the test's tail fails without a GPU, the screenshot is taken before) and `test/layout-pick.test.tsx` (passes).
3. Update the artifact https://claude.ai/artifact/WuKrrCb6t9oBRqdHLbtf7N (source `/mnt/project-files/keys-tools/index.html`, entry `setup2`; replace the `layout-pro` shot idea with the sketch).
4. Open the PR to `feature/wgpu` (title `setup: …`, body headings Issue/Why/Risk/Special things/Design record/Change outline, before/after via `pnpm evidence:publish --file <png> --source-sha <sha> --reviewed`, labels risk:low area:studio, assignee DoodleBears), mark ready, merge on green. The user approved merging when CI is green and things are tested.

## Decision recorded (user, 2026-12-20 16:00 JST)

- When the keys default to 剪映's preset, dragging on a clip's top/bottom halves (the 剪映-style half-zone drag on timeline clips) is also on by default. Wire this default where the half-zone drag setting lives, tied to 剪映 being the track preset in use.

## Gotchas

- Pre-push runs `pnpm check` (20–30 min). Do not use `--no-verify`. Render tests fail with a stale local Wasm engine: run `node scripts/engine-wasm.ts` after pulling engine changes. `tsx-ops-monkey` RSS cap and `node-edits` have been flaky under load; they pass alone.
- Studio tests that press MOGA's track keys pin `'moga.keys.presets': JSON.stringify({ tracks: 'moga' })`, since 剪映 is the default.
- AE fit-to-comp (Ctrl+Alt+F etc.) was handed to another thread.
