# Handoff: switch ops, MCP, CLI and timeline to TSX (MOGA 1.0 item 1, #1233)

Repo: HumanHarness/MOGA. Base branch: `feature/wgpu`. Work branch: `claude/project-thread-cxifw4`.

## Done and merged into feature/wgpu

- PR 1368: set_motion, stagger_layers and pick_variant removed; projects converted on open (`convertOnOpen`); listings show TSX.
- PR 1371: convert-on-open wired into `moga serve` and MCP (not `--by`, not CLI one-shot commands); skills and docs moved to TSX.
- PR 1378 (closes #1375): compose and edit chat modes use TSX tools.
- PR 1440: convert_project converts in-process with engine/convert-core.ts (`nodeHost` in engine/convert-host.ts); bakes go through the `still` op.
- The converter thread's PR 1437 (merged) fixes industrial-ui and transitions, so all 14 examples should now convert.

## Pushed, in draft PR 1450 (3 commits after PR 1440's merge)

https://github.com/HumanHarness/MOGA/pull/1450

1. `The web version converts a project in JSON to TSX when it opens`
   - web/src/moga.ts contextOf: `opened: true, convertReady: loadLibrary`. web/src/store.ts `loadLibrary` fetches engine/library lazily.
   - Bakes are refused in the tab (ops/registry/convert-project.ts `bakeFrames`, `os.platform() === 'browser'`), and that project stays in JSON.
   - engine/convert-core.ts group(): the camera props are cached per frame. Sample's moga-promo converts in 2.7 s instead of 38 s, with byte-identical output.
   - New test: test/web-convert-open.test.ts (listed in test/lists/web.txt).
2. `Two tabs merge a composition in TSX, and the tab reads TSX from its first operation`
   - web/src/tabs.ts merges `.tsx` through sync-patch's tree merge.
   - web/src/moga.ts runOp loads the TSX reader before any project op (`!HOME_OPS.has(name)`).
   - test/web-tabs.test.ts now uses a TSX composition.
3. `patch_composition is gone`
   - The op, its types and its toolset/MCP/hub entries are removed. JSON Patch code moved from ops/project.ts to test/patch-json.ts (`patchJson` helper).
   - The Studio's JSON-only edits (element-timing, format background) use studio/features/json-composition.ts, which does get plus put_composition.
   - Monkey patch steps are put_composition steps.
   - Past calls and history labels named patch_composition are kept for display.

`node scripts/check.ts` passed locally on these three commits (tests, render tests, scene CI, UI perf).

## Remaining steps

1. The branch is pushed (pre-push check passed). PR 1450 is a draft with its labels and assignee set. Mark it ready (`gh api -X POST repos/HumanHarness/MOGA/pulls/1450/ccr/ready_for_review`) and merge it when CI is green.
2. Merge conflict to expect: web thread PR 1438 touches the same runOp line in web/src/moga.ts. Keep `!HOME_OPS.has(name)`, drop its `namesTsx`/`tsxTarget`. Also keep its `renderer: new EngineRenderer(project)` line in contextOf beside `opened`/`convertReady`.
3. Re-check that all 14 examples convert in-process now that PR 1437 has merged. A quick script: copy each `examples/<name>` to a tmp dir, then run `registry.run('convert_project', {}, createContext(dir))`.
4. Still open: move the bench scripts scripts/agent-compose-ab.ts and agent-edit-ab.ts to TSX checks. Optionally make new_composition and new_project create TSX directly (they still write JSON, which is converted on open).
5. When the work reaches main, close #1233, #1297, #1327 and #1375 by hand. Post `Update from thread:` comments via `node scripts/ax-issue.ts update <n> --thread "…" --note "…"`.

## How to verify

- `npx tsc --noEmit -p .`, `node scripts/design-lint.ts`, oxfmt and oxlint.
- `node --test test/web-convert-open.test.ts test/web-tabs.test.ts`: real Chromium, builds the tab.
- `node --test test/ops.test.ts test/edit-rpc.test.ts test/monkey-ways.test.ts test/hub-mcp-projects.test.ts`.
- The Studio type check (nsh) only runs in CI. Check studio/features/element-timing.tsx, studio/features/format.tsx and studio/test/format-window.test.tsx there.
