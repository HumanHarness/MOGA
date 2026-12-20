# Handoff: making effects and nodes easier to add by hand (MOGA Studio)

## Repo, branch, state

- Repo: HumanHarness/MOGA, base branch `feature/wgpu`.
- Done and merged: #2202 (wand on a layer's or a clip's row) and #2217 (effect presets in the palette: show, play, drag).
- In progress: branch `claude/project-thread-3xrgh2-drop-cues` (head 6053f0dd, on top of feature/wgpu 5220c759).
  Pushed to the remote (pre-push check passed).
  `git ls-remote origin claude/project-thread-3xrgh2-drop-cues`. If it is missing, the two commits are
  51bd0094 + 067faa35 + 6053f0dd (see "What the branch does"); redo them from this note.
- Draft PR: https://github.com/HumanHarness/MOGA/pull/2292 (pushed, head 6053f0dd), title
  `studio: Show where a carried effect card goes, and take it on a graph's wire`, labels `risk:medium`, `area:studio`,
  assignee DoodleBears; the body needs a "Design review:" line and evidence screenshots (the evidence check fails otherwise).

## What the user asked (2026-12-20, 13:43 Tokyo)

While an effect card is dragged out of the global search (palette), every place must show a clear indicator:

- the timeline lane and the right-hand layer-list row it would go on (like the preview's dashed outline);
- a layer that cannot take it must look different (not lit the same as one that can);
- in the node graph, a node dragged onto the wire between two nodes shows a hint on the line with an icon;
- cancel must be obvious: letting go over nothing or Esc brings the search back (user accepts no extra marker for
  empty space, since places that take a card are marked);
- record a video of the drag on the Mac mini so they can see the indicators.
  A separate thread audits the "a signal was written in an effect" warnings (state management); not this one.

## What the branch does

- `studio/features/effect-aim.ts` (new): `carriedEffect` and `aim` (which destination the hand is over).
- `studio/features/palette-effects.ts`: destinations set/clear the aim (`carried(w, me, enter)`), `effectDropAt(surface,
  at, {view, aimAt, over})`, `applyEffect(..., after)` inserts into the chain after a picture (one write, undo once).
- `studio/features/effect-drop-cue.tsx` (new): `aimed()`, `EffectDropRow` (row fill: bg-primary/25 ok,
  bg-destructive/20 cannot; overlay is h-10 over tsx-tree-row), `LaneEffectCue`, `DragChip` (chip under the hand:
  加到 badge / 加到 title，接在 X 后面 / photo 不支持画面效果 / 在这里松手或按 Esc 取消).
- `studio/features/graph-effect-drop.ts` (new) + `graph-gesture.ts spliceFits` + `graph-drop.ts dropWire` +
  `graph-view.tsx`: an effect card over a chain wire lights it and shows a + (`graph-drop-plus`); box drags show the + too.
- `timeline-lane-hints.tsx` (new) renders LaneEffectCue + NewTrackLine; `timeline-new-track.ts rowAt` returns top/h.
- `ui/carrying.ts` (new): hint bubbles (ui/button Hint, ui/panel, rail, cloud-panel) stay closed while a card is carried.
- Locales: effects.drop_on, drop_into, drop_not_picture, drop_not_sound, drop_off (9 languages).
- Test: `studio/test/graph-effect-drop.test.tsx` (new). Passing locally: graph-effect-drop, palette-effects,
  clip-effect-add, graph-chain (web target), formal/effect-drag, test/effect-presets.test.ts, design lint, guide map.
- Files at line cap 800: timeline-panel.tsx (800), tsx-nodes.tsx (799); add nothing there.

## Next steps

1. Make sure the branch is on the remote; open the draft PR; subscribe to its activity; watch CI.
2. Mac mini (Remote Control, folder /Users/doodlebear/code, copy at moga-2217.noindex): check out the branch, keep nsh at
   the pinned 714e798 (turn off the nsh-swapping Git hook: MOGA_NSH_HOOK=off), and record light+dark videos of: card
   over a layer row (ok and photo = cannot), over a timeline lane, over the preview, over a graph wire (+ shows), a node
   box dragged onto a wire, over nothing (chip says Esc), Esc mid-drag. Its earlier "before" recordings are at
   https://claude.ai/artifact/1bUbMCoLHN2qNuri8RbtQz. The native drag uses its patched nsh test driver (saved in
   driver-check/ on the Mac).
3. Gallery artifact (before/after, light+dark, one per feature): https://claude.ai/artifact/5z8UbpgoBiwMTFQ6XDG5HY
   (slug 285e8e83-bda1-4a08-8b8c-f4a4792998e7). Add a "拖放提示" item; uploading Mac shots to media.botharness.ai via
   `pnpm evidence:publish` needs the user's OK each time (they approved it once, for the 16 shots of #2217).
4. Merge rule from the user: merge only when CI is green, the Mac real-device test passed, TLA and tests have no gaps,
   and no edge case is left. Then squash-merge.

## Gotchas

- Pre-push hook runs the full `pnpm check` (~30 min). Its render tests need `engine/pkg` (build with
  `node scripts/engine-wasm.ts`, ~2 min). `nsh check --tsc` on this base shows 31 errors in untouched files
  (account.tsx, export*.tsx, imports.tsx, review.tsx, *.types.ts); none come from this branch.
- Web UI tests: `cd studio && nsh test --target web test/<x>.test.tsx`, servers `node cli/moga.ts serve --project
  /tmp/fx-proj --port 8793` and `--port 8790` (a copy of examples/tobs with engine/fixture/source/layers.tsx as
  compositions/layers.tsx, a picture `photo`, compositions/voice.tsx). Make `out/studio-nsh/` first. The web target
  cannot hold a drag, so hover cues are only visible on the Mac.
- Don't open Finder/Explorer windows on the user's machines; use the HumanHarness/nsh fork pinned (714e798).

## Mac recordings of the code before PR 2292 (2026-12-20)

8 videos, light and dark: https://claude.ai/artifact/1bUbMCoLHN2qNuri8RbtQz (raw files and scripts on the Mac in
/Users/doodlebear/code/moga-drag-video-2026-12-20/). Recorded on merged feature/wgpu, so before #2292. Findings:

- Effect card: the preview cue is clear; collapsed layer rows and timeline lanes were too faint, and rows that cannot
  take the effect lit the same (#2292 addresses both; re-record to confirm).
- A node box dragged onto a wire (graph-drop.ts / graph-view.tsx box drag), still open after #2292:
  1. On a short wire the held box covers the lit wire; draw the hint above the boxes and make the held box translucent
     (#2292 adds the + at the wire's middle, but it may still sit under the held box).
  2. Esc while holding does nothing; the drop still inserts. Esc should put the box back and insert nothing.
  3. One drag needs two ⌘Z (place_nodes and write_tsx_nodes are separate history entries); make it one.
  4. After inserting on a short wire the box overlaps its neighbour; make room.
     Fix 2 and 3 first (the user's "every state can go back").
