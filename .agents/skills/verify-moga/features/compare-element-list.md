# What a version changed, in the element list and on the frames

## Sub-features

- In a compare tab (a History row, a "写入合成" row, a reply's change), the tab column's layer rows colour what the version changed: changed amber, added green (the theme's label roles, `DIFF_LOOK` in `studio/features/diff-status.ts`). Unchanged rows look as they do outside a compare tab.
- Before and after share one playhead. The frames sit side by side or stack when that gives them more room. 框出改动 starts off and remembers the last choice.
- When the preview is closed, a reply's comparison in chat shows the same pair. Expand its changed parts to jump to one, or press 全片 to watch from the start.
- The status comes from the History diff the compare tab already loaded (the `changes` operation's units, `changes()` in `studio/features/review.tsx`), not a diff of its own.
- A changed or added layer's row offers 撤回此改动, which asks first when the layer changed again since.
- The timeline panel shows both versions along time (`studio/features/timeline-compare.tsx`): kinds counted and filtered in its header, ‹ › through the changes, old places over or above the new ones, removed layers at their old place, the values that changed with both sides' keyframes, and 撤回此改动 at a changed row's end. 按内容对齐 has the before frame wait for time put in.
- In the layer list a removed layer has no row (the timeline has one): it is outlined red where it was on the 改动前 frame.
- 框出改动's outlines take the same colours: a changed element on both frames, an added one on 改动后, a removed one on 改动前. A row rested on or picked stays strong while the others go soft, and is outlined even with 框出改动 off.
- Pressing a changed or added row picks it as on the preview (no selection toolbar in a compare tab) and puts the playhead in its stretch when it is off screen.
- Leaving the compare tab clears all of it.

## How to get to it (user POV)

Open 历史, press a version that wrote a composition; the preview opens it before and after, and the tab column lists the composition's elements under the tabs.

## Driving it with verify-moga

Studio (web target, against `moga serve`): `nsh test --target web test/element-revert.test.tsx` changes a layer, opens the version in the compare tab and takes the change back from its row; outlines are `compare-mark-<before|after>-<status>` after pressing `compare-marks`. With the extra turns from `scripts/studio-seed-turns.ts`, run `nsh test --target web test/turn-frames.test.tsx` for the pair in chat, the list toggle, jumping to a part and whole-film playback.

The timeline: `node scripts/studio-ui.ts studio/test/compare-timeline.test.tsx` writes a track and a layer composition twice, compares each and reads its rows (`timeline-compare-row-<id>`, `timeline-compare-badge-<id>-<kind>`), with `--target web` for pictures.

## Gotchas

- Only the compare tab's own composition is coloured: a step that reached several compositions colours the one looked at.
- A nested composition changed inline (a scene unit) colours its row but is not outlined (outlines are for layers).
