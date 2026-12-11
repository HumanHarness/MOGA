# Up a level: the compositions that use a composition

## Sub-features

- `used_in { composition, t? }`: one row per element of another composition that shows this one (`composition`, `element`, `in` = the nested composition it sits in, `start`/`end` in that composition's seconds). With `t`, each row gives `at`: where `t` of this composition plays there (the element's `in`, `start` and `rate` taken back, a loop's earlier time on its next pass, held inside the element's stretch). Empty for a composition nothing nests. Agents use `list_compositions` (`nests`) instead (REPLACED).
- Studio: the play bar's row, after 循环, shows a chip for the composition in the preview: nothing when nothing uses it; the one composition (its icon and name, an arrow up) when one element uses it, pressed to go up; or 用在 N 个合成里 / the one parent's name when there are several uses, opening a searchable list with a row per use (its composition's icon and name, how many times it is used there, the use's stretch). Going up opens that composition in a preview tab (the existing one or a new one), picks the nesting element and puts the playhead where the shown time plays there.
- Shortcut: Ctrl/⌘+↑ (`up-level`, Settings › 快捷键): goes up at once with one use, else opens the list.

## How to get to it (user POV)

Open a composition that another composition nests (double-click it in the library, or double-click its element on the preview). The chip sits in the play bar's row, right of the loop button.

An inline composition opens from its row’s open button or a double click on its image. Its tab lists its direct elements. In the parent, hovering the same image outlines the composition. In its own tab the pointer can select what it contains. Shift-click selects a range and Ctrl/Command-click toggles one row. Use the right-hand chevron to open or close the element’s timing, values and keyframes. Selecting rows leaves disclosure unchanged.

## Driving it with verify-moga

In Studio, run `nsh test --target web test/tab-elements.test.tsx` for opening named and inline compositions, selecting rows and returning to the parent.

```bash
node cli/moga.ts used_in logo 1.5 --project $RUN/project | jq -c '.[] | {composition, element, start, end, at}'
```

Studio: open the nested composition's tab, press `used-in` (several: then a row `used-in-<composition>-<element>`); the preview shows the parent's tab with the element picked and `playbar` at `at`.

## Gotchas

- Uses are direct: a composition nested in one that is itself nested lists only the composition that holds its element.
- Hidden in an element's own tab (an element played alone); the comment button follows the same rule.
