import { paintAttrs, type PenStyle } from '../../core/pen.ts';
import { idsIn } from '../../core/tsx-tracks.ts';
import type { TsxTree } from '../../core/tsx-tree.ts';
import { newId } from './graph-gesture.ts';

type Bounds = { x: number; y: number; w: number; h: number };
export type ShapeDraft = {
  file: string;
  origin: string;
  tag: 'Rect' | 'Ellipse' | 'Polygon' | 'Star';
  start: number;
  x: number;
  y: number;
  bounds: Bounds | null;
};

export function renamedShape(d: ShapeDraft | null, from: string, to: string) {
  return d?.file === from ? { ...d, file: to } : d;
}

/** What a release writes. An escaped drag, a click or a change of tab writes nothing. */
export function shapeEdit(
  d: ShapeDraft | null,
  file: string | null,
  origin: string | undefined,
  tree: TsxTree | undefined,
  style: PenStyle,
  reserved: string[] = [],
) {
  if (!tree?.root[0] || !d?.bounds || d.file !== file || d.origin !== origin) return null;
  const { x, y, w, h } = d.bounds;
  const tag = d.tag;
  const taken = idsIn(tree);
  for (const id of reserved) taken.add(id);
  const id = newId(tag, taken);
  const number = (n: number) => '{' + +n.toFixed(4) + '}';
  const attrs: Record<string, string> = { x: number(x), y: number(y), start: '{' + d.start + '}', ...paintAttrs(true, style) };
  if (tag === 'Rect' || tag === 'Ellipse') {
    attrs.w = number(w);
    attrs.h = number(h);
  } else {
    attrs.radius = number(w / 2);
    if (tag === 'Polygon') attrs.sides = '{6}';
    else {
      attrs.points = '{5}';
      attrs.inner = '{0.5}';
    }
  }
  return { layer: null, edit: { edit: 'add', node: { tag, id, attrs } } } as const;
}
