# The library's order, and opening an item in the preview

## Sub-features

- `browse { sort, order }`: `default` (kind by kind, as the project keeps them), `name`, `duration` (compositions, videos, and sounds measured with ffprobe), `created`, `modified` (a component folder changed when any file in it last did). `order` is `asc` or `desc`; times start newest first, names A→Z, lengths shortest first. Items without the value (a picture's length, a token's times) go last either way.
- Each item kept in a file carries `created` and `modified` (ms).
- Studio: the library's filter menu has a 排序 section (类型, 名称, 时长, 创建时间, 修改时间) and 升序/降序 once one is picked; a non-default order shows as a chip under the search whose × goes back to 类型. Kept across launches (`moga.library-sort`).
- A composition with no icon chosen shows three stacked layers in its library row and preview tab. New composition uses layers with a plus in the library and the open-tab menu.
- Opening an item from the library (its button or a double click) shows the preview panel if it was hidden or behind another tab.

## How to get to it (user POV)

Library › the filter button beside the search › 排序. Double-click any composition, video, picture or sound with the preview panel closed.

## Driving it with verify-moga

```bash
node cli/moga.ts browse --project $RUN/project --kind composition --sort modified --order desc | jq -c '[.items[] | {name, modified}]'
node cli/moga.ts browse --project $RUN/project --sort duration | jq -c '[.items[] | {name, duration}]'
```

Studio: press `library-filter`, then `sort-duration` and `order-desc`; `active-sort` shows under the search. Hide the preview (header right-click › hide), double-click a row: the preview panel comes back with that tab in front.

In a copy of `examples/tobs`, search for `teaser`. In the grid and again in the list, drag from blank space across two items. The intersected items highlight as the mouse moves. Release and check the selected count in the floating bar at the bottom of the list. The first visible item stays in place. Scroll to the end and check that the last row is reachable above the bar. Run `studio/test/library-selection.test.tsx` on the web target to check the item identities in each view.

After a rectangle selection, Ctrl-click (or ⌘-click) to toggle one item. Shift-click selects the range from the anchor. Shift-drag adds the intersected items. Ctrl-drag or ⌘-drag toggles them against the selection at mouse-down. Retract the rectangle before release and check that items outside it return to their previous state. The headless desktop test is `studio/test/library-modifiers.test.tsx`.

## Gotchas

- Where the file system keeps no birth time, `created` is the earlier of its change times.
- MOGA Hub (scope `online`) ranks its own packages; the order section is hidden there.
