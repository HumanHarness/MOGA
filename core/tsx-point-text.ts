// The TSX format's 3.0 → 4.0 step (#2063): a `<Text>` without a `w` of its own stands by the edge its `align` names.
//
// In 3.0 such a text (one line or several, as wide as its widest) stood centred on its `x` whatever its `align`, which
// only laid its lines out within that width. In 4.0 `align="left"` puts its left edge at `x` and `"right"` its right
// edge, as point text does. So a text without `w` and without `anchorX` whose `align` is not `center`:
//
// - written as one line (a literal text with no line break) drops its `align`, which did nothing;
// - along a `path` keeps it: there `align` says where on the path it stands, and its `x` places nothing;
// - otherwise keeps it and is anchored at its own middle, `anchorX="50%"`, so its lines are laid out as before and the
//   whole stands where it stood. A share, not `size("<id>")`: an id says one size in a frame, while a copy of a
//   `<Repeat>`, a unit of a `<Units>` or a text of the same id in another group each has its own.
//
// The picture does not change: test/tsx-point-text-frames.test.ts draws every case with the engine before it as written
// and with 4.0's once moved. Pure.

import type { TsxEl, TsxTree } from './tsx-tree.ts';
import { valueOf } from './tsx-values.ts';

/** A tree in format 3.0 written in 4.0. */
export function pointText(tree: TsxTree): TsxTree {
  const walk = (el: TsxEl): TsxEl => {
    const children = el.children.map(walk);
    const attrs = el.tag === 'Text' ? standing(el) : el.attrs;
    return attrs === el.attrs && children.every((c, i) => c === el.children[i]) ? el : { ...el, attrs, children };
  };
  return { ...tree, root: tree.root.map(walk) };
}

/** A text's attributes written so it stands where 3.0 stood it. */
function standing(el: TsxEl): Record<string, string> {
  const { align, w, anchorX, text, path } = el.attrs;
  // along a path its align says where on the path it stands, as before
  if (align === undefined || w !== undefined || anchorX !== undefined || path !== undefined) return el.attrs;
  const said = valueOf(align);
  if (said.kind === 'text' && said.text === 'center') return el.attrs;
  const words = text === undefined ? undefined : valueOf(text);
  const oneLine = words?.kind === 'text' && !words.text.includes('\n');
  if (oneLine) {
    const { align: _, ...rest } = el.attrs;
    return rest;
  }
  return { ...el.attrs, anchorX: '"50%"' };
}
