// Each element's main colours in the theme shown, by id, read from what the open composition's file writes
// (core/element-colors.ts): the dots after its name in the element list (ui/color-dots.tsx).
import { elementColors } from '../../core/element-colors.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';
import { scopedComputed } from '../scope';
import { tokenList } from './choices';
import { tsxOpen } from './tsx-open';

/** An attribute's text or colour; keyframes, numbers and expressions have none to show. */
const written = (src: string): string | undefined => {
  const v = valueOf(src);
  return v.kind === 'color' ? v.color : v.kind === 'text' ? v.text : undefined;
};

export const colorsOf = scopedComputed((): Record<string, string[]> => {
  const open = tsxOpen();
  if (!open?.tree) return {};
  const tokens = new Map(tokenList(open.path.replace(/^compositions\/|\.tsx$/g, ''))?.map((x) => [x.ref, x.value]));
  const out: Record<string, string[]> = {};
  const read = (els: readonly TsxEl[]) => {
    for (const el of els) {
      const props = Object.fromEntries(Object.entries(el.attrs).map(([name, src]) => [name, written(src)]));
      out[el.id] = elementColors({ type: el.tag.toLowerCase(), props }, (ref) => tokens.get(ref));
      read(el.children);
    }
  };
  read(open.tree.root[0]?.children ?? []);
  return out;
});
