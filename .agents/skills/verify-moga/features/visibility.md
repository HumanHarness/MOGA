# Hidden and shown alone: what the preview leaves out, and showing all again

## Sub-features

- The selection toolbar's hide (H, `toolbar-hide`) and alone (F, 只看选中, `toolbar-focus`) change only how the tab in front looks at its composition ([decision](../../../../docs/decisions/studio.md#view-only-visibility)). Each tab keeps its own; nothing is saved to the document, so `lint`, `look`, `render` and export see every element.
- The play bar's tool row, before the pick tools, shows a chip while anything in the tab is hidden or alone: 隐藏 N · 只看 M (just the kind in effect), the elements named on a pause. Where the row's free space does not fit it (an iPad's narrow preview), a short chip (`visibility-badge`: icon and counts) floats above the play bar's right end beside 批注 instead. It reserves nothing, so no control moves and the row (`tool-row`) never wraps for it.
- The tab column's element list: a hidden row ends with `element-look-<id>` (eye-off), an alone one with the focus icon; pressing it shows that element only again (undo puts it back). Other rows show nothing there, rows stay one line and do not move.
- Pressing the chip (or its ✕) shows everything again in that tab only; the snack bar's 撤回 and Ctrl/⌘+Z put it back until the project changes.

## How to get to it (user POV)

Pick an element on the preview, press H or F on the toolbar, close the toolbar: the chip is in the row with play, the clock and loop. Press it to see everything again.

## Driving it with verify-moga

Studio only (it never reaches the server): `studio/test/visibility.test.tsx` (`nsh test --target web`, against a seeded demo) hides, solos, both, checks another tab and undo, at a desktop's and an iPad's size, light and dark; `studio/test/visibility-rows.test.tsx` (on `elements-entry.tsx`'s composition, F6) does the same from the element list's rows. The chip is `visibility`; its accessibility label names the elements (隐藏了：…, 只看：…).

## Gotchas

- H and F act on a pick's tracks: hiding the headline hides every element on its track (the count says how many).
- Not shown in an element's own tab (an element played alone), as the comment button.
- An element both hidden and alone is hidden on the stage; its row shows hidden, and a press leaves it alone.
- The seeded demo's compositions hold only nested compositions, whose rows never get the icon: drive rows on the F6 composition.
