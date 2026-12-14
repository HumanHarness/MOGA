# What a version changed, in the element list and on the frames

## Sub-features

- In a compare tab (a History row, a "写入合成" row, a reply's change), the tab column's element list colours each row the version changed: changed amber, added green, removed red (the theme's label roles, `DIFF_LOOK` in `studio/features/diff-status.ts`). Unchanged rows look as they do outside a compare tab.
- Before and after share one playhead. The frames sit side by side or stack when that gives them more room. 框出改动 starts off and remembers the last choice.
- When the preview is closed, a reply's comparison in chat shows the same pair. Expand its changed parts to jump to one, or press 全片 to watch from the start.
- The status comes from the History diff the compare tab already loaded (the `changes` operation's units, `changes()` in `studio/features/review.tsx`), not a diff of its own.
- Removed elements are not in the after composition: they are listed after the rest, red, and pressing one moves to its time without selecting it. Resting on one outlines where it was on the 改动前 frame.
- Over the rows, a count per status (改动：N, 新增：N, 删除：N) and a filter button (只看这个版本改动的), on initially.
- 框出改动's outlines take the same colours: a changed element on both frames, an added one on 改动后, a removed one on 改动前. A row rested on or picked stays strong while the others go soft, and is outlined even with 框出改动 off.
- Pressing a changed or added row picks it as on the preview (no selection toolbar in a compare tab) and puts the playhead in its stretch when it is off screen.
- Leaving the compare tab clears all of it.

## How to get to it (user POV)

Open 历史, press a version that wrote a composition; the preview opens it before and after, and the tab column lists the composition's elements under the tabs.

## Driving it with verify-moga

Studio (web target, against `moga serve`): `nsh test --target web test/diff-rows.test.tsx` writes `diff-demo` twice (one element changed, one added, one removed), opens the newest version in the compare tab and checks each row's fill (`element-item-<id>`, in the hue of its status's count pill), counts `element-diff-<status>`, the filter `element-diff-only`, and outlines `compare-mark-<before|after>-<status>` after pressing `compare-marks`. With the extra turns from `scripts/studio-seed-turns.ts`, run `nsh test --target web test/turn-frames.test.tsx` for the pair in chat, the list toggle, jumping to a part and whole-film playback.

## Gotchas

- Only the compare tab's own composition is coloured: a step that reached several compositions colours the one looked at.
- A nested composition changed inline (a scene unit) colours its row but is not outlined (outlines are for layers).
- Narrow, the column folds to icons: the fills stay, the counts and filter hide.
