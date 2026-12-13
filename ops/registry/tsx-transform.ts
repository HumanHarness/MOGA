// transform_elements on a TSX composition (compositions/<name>.tsx), as the transform box: each element moved by
// frame pixels, scaled and turned around a pivot (default its own anchor, so it stays where it is), at the moment
// shown. A value with keyframes gets one there; one without is set where it rests. Its x and y are taken to be frame
// pixels, as they are when its parents neither move, scale nor turn. Part of the operation registry (DP6).
import { findElement } from '../../core/tsx-attr.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { windowOf } from '../../core/tsx-time.ts';
import type { TsxTree } from '../../core/tsx-tree.ts';
import { keyAt, valueOf } from '../../core/tsx-values.ts';
import type { Context } from '../context.ts';
import { tsxProps } from '../tsx-compile.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';

type Point = { x: number; y: number };
const round = (n: number) => +n.toFixed(4);

/** The tree with `attr` of the element at `path` set to `value` at local time `t`: a keyframe when it has them. */
function setAt(tree: TsxTree, path: string, attr: string, value: number, t: number): TsxTree {
  const f = findElement(tree, path);
  if ('why' in f) throw new Error(f.why);
  const src = f.el.attrs[attr];
  const now = src === undefined ? null : valueOf(src);
  if (now && now.kind !== 'number' && now.kind !== 'keys') throw new Error(`${f.el.id}'s ${attr} is worked out in the file: change it there`);
  const v = round(value);
  return ok(editTree(tree, { edit: 'attr', element: path, attr, value: attrSource(now?.kind === 'keys' ? keyAt(now.stops, round(t), v) : v) }));
}

export async function tsxTransformElements(
  ctx: Context,
  rel: string,
  i: { elements: string[]; at: number; move?: Point; scale?: number; rotate?: number; pivot?: Point; anchor?: Point; spaces?: unknown; size?: unknown },
) {
  if (i.anchor || i.spaces || i.size) throw new Error('anchor, spaces and size are not yet for a TSX composition');
  let tree = readTsx(ctx.project.dir, rel).tree;
  const turn = ((i.rotate ?? 0) * Math.PI) / 180;
  const k = i.scale ?? 1;
  for (const name of i.elements) {
    const f = findElement(tree, name);
    if ('why' in f) throw new Error(f.why);
    const w = windowOf(tree, f.path);
    if ('why' in w) throw new Error(w.why);
    const props = await tsxProps(ctx.project.dir, rel, f.el.id, i.at);
    if (!props || 'diagnostics' in props) throw new Error(`${rel} does not compile, or has no element ${f.el.id}`);
    const num = (n: string, d: number) => {
      const v = props.find((p) => p.name === n)?.value;
      return typeof v === 'number' ? v : d;
    };
    let x = num('x', 0);
    let y = num('y', 0);
    if (i.pivot) {
      const [dx, dy] = [x - i.pivot.x, y - i.pivot.y];
      x = i.pivot.x + k * (dx * Math.cos(turn) - dy * Math.sin(turn));
      y = i.pivot.y + k * (dx * Math.sin(turn) + dy * Math.cos(turn));
    }
    x += i.move?.x ?? 0;
    y += i.move?.y ?? 0;
    const at = i.at - w.start;
    const path = f.path.join('/');
    if (x !== num('x', 0)) tree = setAt(tree, path, 'x', x, at);
    if (y !== num('y', 0)) tree = setAt(tree, path, 'y', y, at);
    if (k !== 1) tree = setAt(tree, path, 'scale', num('scale', 1) * k, at);
    if (i.rotate) tree = setAt(tree, path, 'rotate', num('rotate', 0) + i.rotate, at);
  }
  writeTsxTree(ctx.project.dir, rel, tree);
  return { elements: i.elements };
}
