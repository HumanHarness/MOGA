# Handoff: clip halves follow-ups (MOGA)

Thread: "参考 Avid Smart Tool 改进片段拖拽". The main feature is done and merged: PR #2273
(https://github.com/HumanHarness/MOGA/pull/2273, squash 0ce58c1b into `feature/wgpu`). It makes a track clip's upper
half overwrite and its lower half extract/splice-in, as Avid's Smart Tool does. Docs: `docs/decisions/timeline.md#halves`.
Before/after artifact: https://claude.ai/artifact/TnKLgYEaW3B8nLJuqNcsVS (files in /mnt/project-files/clip-halves/).

## What the person asked for next ("已知缺口这里我觉得都要修复")

1. A clip dropped wholly past the composition's end vanished from the timeline and could not be scrolled to. **WIP, see below.**
2. Test with a physical mouse on a real machine, not only nsh test-driver input. **Not done.**
3. (Reported as known) after letting go of an insert/overwrite, neighbours showed their new place 0.4–2.8 s later on
   BEAR-PC. **Measured here: 12–17 ms** from release to neighbour update (web target, 3 runs). Server side,
   move_elements takes ~20 ms. So the BEAR-PC lag looks environmental: its preview fails with D3D12 shader errors
   (#2262). Re-measure there during the physical-mouse test. During the hold itself, the rows show only the dragged
   clip moved, not the neighbours trimmed or pushed. The stage preview shows the full result. That is unchanged.

## WIP branch: `claude/clip-past-end-1797744748` (HumanHarness/MOGA, based on feature/wgpu f876b950)

Two commits, cc654a85 and the oxfmt fix 7380a3bc, are **pushed to the remote branch** (with `--no-verify`, at the
person's request). There is no PR yet. The pre-push `pnpm check` failed in its "render tests" step, and that has not
been checked. This change touches only Studio UI and docs, so the base or the machine is the likely cause. Rerun
`pnpm check` before opening the PR. Just check out the branch; the patch files are no longer needed.

Changes:

- `studio/features/timeline-view.ts`:
  - `compositionLength()` is the composition's length.
  - `timeLength` (scopedComputed) runs to the last clip's end.
  - `fit` uses `compositionLength`, so the zoom does not jump when a clip goes past the end.
  - `setView` keeps `from` at fit too.
  - New `scrollable()`.
- `studio/features/timeline-foot.tsx`: the scrollbar uses `scrollable()` instead of `!fitted()`.
- `studio/features/timeline-range.tsx`:
  - New `PastEndBand`: `bg-surface-container-low/60` over the lanes past the end, testID `timeline-lanes-past-end`.
  - The work area is clamped to `compositionLength`.
- `studio/features/timeline-ruler.tsx`: the playhead scrub is clamped to `compositionLength`.
- `studio/features/timeline-panel.tsx` (exactly 800 lines, the max): renders `<PastEndBand>`; the `length` alias is removed.
- `studio/features/timeline-halves.tsx`:
  - `halvesOn` now follows `presetOf('tracks', chosen())`.
  - **Behaviour change to confirm with the person:** since #2276 the default track preset is 剪映's, so halves are now
    OFF by default unless MOGA keys are chosen. Before this commit, halves were on for anyone who had not chosen a preset.
    The person originally picked "MOGA 预设默认打开" when MOGA was the default.
- `studio/test/timeline-halves.test.tsx`: storage picks MOGA keys (`'moga.keys.presets': '{"tracks":"moga"}'`).
- New `studio/test/timeline-past-end.test.tsx`: passes 2/2, light and dark.
- `docs/decisions/timeline.md`: §7.11 (beyond) and the halves paragraph.
- `ops/registry/guide-targets.json`: regenerated.

Screenshots (before = base, clip gone; after = band and scroll): `/mnt/project-files/clip-halves/past-end-{before,after}-{light,dark}.png`.
These are not yet added to the artifact.

## Next steps

1. Studio regression tests on a fresh seed:
   - Passing: `timeline-quick` 2/2, `timeline-halves` 4/4, `timeline-past-end` 2/2.
   - **Failing, not yet investigated:** `timeline-range` (0/4), `timeline-panel` (0/2), `timeline-move-track` (0/2),
     `timeline-new-track` (0/2).
   - Run each on the base worktree (`git worktree add ../moga-base origin/feature/wgpu`) to see whether they already
     fail there. Likely suspects:
     - halves now off by default (move-track and new-track set halves 'off' already, so probably not);
     - `setView` keeping `from` at fit;
     - `timeLength` and the scrollbar.
2. Add the past-end before/after pictures to the artifact. It is published from
   /mnt/project-files/clip-halves/index.html with publish_files (slug d8e16077-e304-47f1-ab65-73f711b793c1).
3. Open a draft PR into `feature/wgpu`. Follow the template and evidence rules: `pnpm evidence:publish --file … --source-sha <full sha> --reviewed`.
4. Ask the person: halves default under 剪映 keys, on or off.
5. Physical mouse test on BEAR-PC (D:\code, worktree D:\code\moga-halves). It needs the person at the machine to grant
   mouse control. Drag one upper half and one lower half, and re-measure the release-to-neighbour lag.

## Gotchas

- Studio web tests need `moga serve` on 8790 with a fresh seed:
  `P=$(node scripts/studio-seed.ts --tracks | tail -1); MOGA_FILE_MANAGER=off node cli/moga.ts serve --project "$P"`.
  A failing test that edits `cut` can leave the seed changed. Reseed before trusting results.
- The `nsh test` runner has no `fetch`, so drive edits through the UI. For example, nudge with Alt+Shift+→ under MOGA keys.
- With halves on, press or drag `timeline-clip-over-<id>`, not `timeline-clip-<id>`.
- The pre-push hook runs `pnpm check`, which takes ~30 min.
- nsh must be the pinned HumanHarness/nsh fork: `node scripts/setup-nsh.ts --link`.
- Never open a file manager: set `MOGA_FILE_MANAGER=off`.
